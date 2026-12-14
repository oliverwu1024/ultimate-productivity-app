import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUp, Check, CircleAlert, RotateCcw, Sparkles, Wrench, X } from 'lucide-react'
import clsx from 'clsx'
import { ConfirmDialog } from '@/components/Modal'
import { buttonClass } from '@/components/styles'
import { api, ApiError } from '@/lib/api'
import { hhmm } from '@/lib/dates'
import { CATEGORIES, PRIORITIES } from '@/lib/calendar'
import type { ChatMessage, ChatSendResponse, EventCategory, EventPriority, ParsedCalendarFields, ToolInvocation } from '@/lib/types'
import { renderInlineMarkdown } from './markdown'

type ProposalState = 'pending' | 'creating' | 'created' | 'cancelled'
/** `key` is fixed when the turn is created, so swapping the optimistic
 *  bubble's local id for the server id doesn't remount (and re-animate) it. */
type Turn =
  | { key: string; kind: 'user'; msg: ChatMessage }
  | { key: string; kind: 'assistant'; msg: ChatMessage }
  | { key: string; kind: 'tool'; inv: ToolInvocation }
  | { key: string; kind: 'proposal'; inv: ToolInvocation; state: ProposalState }
  | { key: string; kind: 'chips'; options: string[] }

type Undo = { kind: string; id: string; message: string }

/** RFC 3339 with local offset (chrono Local::now().to_rfc3339()). */
function nowLocal(): string {
  const d = new Date()
  const off = -d.getTimezoneOffset()
  const p = (n: number) => String(Math.floor(Math.abs(n))).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${off >= 0 ? '+' : '-'}${p(off / 60)}:${p(off % 60)}`
}

export function Coach() {
  const { t, i18n } = useTranslation()
  const qc = useQueryClient()
  const history = useQuery({ queryKey: ['chat'], queryFn: () => api.get<ChatMessage[]>('/ai/chat/messages'), staleTime: Infinity })
  const [turns, setTurns] = useState<Turn[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [undo, setUndo] = useState<Undo | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const seeded = useRef(false)

  // Seed from history once.
  useEffect(() => {
    if (seeded.current || !history.data) return
    seeded.current = true
    setTurns(history.data.map((m): Turn => (m.role === 'user' ? { key: m.id, kind: 'user', msg: m } : { key: m.id, kind: 'assistant', msg: m })))
  }, [history.data])

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [turns.length, sending])

  const errText = (e: unknown) => (e instanceof ApiError ? e.message : String(e))

  const send = async (raw: string) => {
    const text = raw.trim()
    if (!text || sending) return
    const localKey = `local-${crypto.randomUUID()}`
    setTurns((ts) => [...ts, { key: localKey, kind: 'user', msg: { id: localKey, role: 'user', content: text, created_at: new Date().toISOString() } }])
    setSending(true)
    setError(null)
    try {
      const resp = await api.post<ChatSendResponse>('/ai/chat/messages', { content: text, now_local: nowLocal() })
      // Build the new turns outside the state updater: updaters run later,
      // so anything read after setTurns must not be computed inside one.
      let committed: Undo | null = null
      const added: Turn[] = []
      for (const inv of resp.tool_invocations ?? []) {
        if (inv.status === 'proposed' && inv.proposed_event) {
          added.push({ key: `p:${inv.id}`, kind: 'proposal', inv, state: 'pending' })
        } else {
          if (inv.committed && inv.committed_resource && !committed) {
            committed = { kind: inv.committed_resource.kind, id: inv.committed_resource.id, message: inv.summary }
          }
          added.push({ key: `t:${inv.id}`, kind: 'tool', inv })
        }
      }
      added.push({ key: resp.assistant_message.id, kind: 'assistant', msg: resp.assistant_message })
      if (resp.clarification_options?.length) {
        added.push({ key: `c:${resp.assistant_message.id}`, kind: 'chips', options: resp.clarification_options })
      }
      setTurns((ts) => [
        ...ts.map((x): Turn => (x.key === localKey && x.kind === 'user' ? { ...x, msg: resp.user_message } : x)),
        ...added,
      ])
      if (committed) {
        setUndo(committed)
        // The coach changed data — let the other pages refetch.
        void qc.invalidateQueries({ queryKey: ['checklist'] })
        void qc.invalidateQueries({ queryKey: ['calendar'] })
      }
    } catch (e) {
      setTurns((ts) => ts.filter((x) => x.key !== localKey))
      setInput(text) // give the text back so nothing is lost
      setError(errText(e))
    } finally {
      setSending(false)
    }
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    const text = input
    setInput('')
    void send(text)
  }

  const setProposal = (key: string, state: ProposalState) =>
    setTurns((ts) => ts.map((x) => (x.key === key && x.kind === 'proposal' ? { ...x, state } : x)))

  const createProposal = async (key: string, f: ParsedCalendarFields) => {
    setProposal(key, 'creating')
    try {
      await api.post('/calendar', {
        title: f.title,
        description: f.description ?? null,
        start_time: f.start_time,
        end_time: f.end_time,
        category: (CATEGORIES.includes(f.category as EventCategory) ? f.category : 'other') as EventCategory,
        priority: (PRIORITIES.includes(f.priority as EventPriority) ? f.priority : 'medium') as EventPriority,
        is_recurring: false,
        recurrence_rule: null,
        color: null,
        is_done: null,
        reminder_minutes: f.reminder_minutes ?? null,
        event_tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      })
      setProposal(key, 'created')
      void qc.invalidateQueries({ queryKey: ['calendar'] })
    } catch (e) {
      setProposal(key, 'pending')
      setError(t('chat.err_create_event', { error: errText(e) }))
    }
  }

  const doUndo = async () => {
    if (!undo) return
    const u = undo
    setUndo(null)
    try {
      if (u.kind === 'checklist') await api.del(`/checklist/${u.id}`)
      else if (u.kind === 'checklist_complete') await api.post(`/checklist/${u.id}/uncomplete`)
      void qc.invalidateQueries({ queryKey: ['checklist'] })
    } catch (e) {
      setError(t('chat.err_undo_failed', { error: errText(e) }))
    }
  }

  const doReset = async () => {
    setConfirmReset(false)
    setSending(true)
    setError(null)
    try {
      await api.post('/ai/chat/reset')
      setTurns([])
      setUndo(null)
      qc.setQueryData(['chat'], [])
    } catch (e) {
      setError(errText(e))
    } finally {
      setSending(false)
    }
  }

  const proposalBody = (f: ParsedCalendarFields) => {
    const s = new Date(f.start_time), e = new Date(f.end_time)
    const day = (d: Date) => new Intl.DateTimeFormat(i18n.language, { weekday: 'short', day: 'numeric', month: 'short' }).format(d)
    const cat = CATEGORIES.includes(f.category as EventCategory) ? t(`common.category_${f.category}`) : f.category
    return s.toDateString() === e.toDateString()
      ? `${day(s)} · ${hhmm(f.start_time)} – ${hhmm(f.end_time)} · ${cat}`
      : `${day(s)} ${hhmm(f.start_time)} → ${day(e)} ${hhmm(f.end_time)} · ${cat}`
  }

  return (
    <main className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3 pt-2">
        <h1 className="font-display text-4xl leading-[1.05] font-bold tracking-tighter text-brand sm:text-[52px]">{t('nav.coach')}</h1>
        <button type="button" onClick={() => setConfirmReset(true)} disabled={sending || turns.length === 0} className={buttonClass.outline}>
          <RotateCcw size={16} aria-hidden />{t('chat.start_fresh')}
        </button>
      </div>

      <section className="relative flex h-[calc(100dvh-15rem)] min-h-[28rem] flex-col overflow-hidden rounded-tile border border-line bg-card">
        <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8" aria-live="polite">
          {history.isPending ? (
            <p className="py-10 text-center text-muted">{t('common.loading')}</p>
          ) : turns.length === 0 ? (
            <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-12 text-center">
              <span className="flex size-14 items-center justify-center rounded-full bg-coach text-on-coach"><Sparkles size={26} aria-hidden /></span>
              <h2 className="font-display text-2xl font-bold">{t('chat.empty_title')}</h2>
              <p className="text-[15px] text-muted">{t('chat.empty_body')}</p>
            </div>
          ) : (
            <ol className="mx-auto flex max-w-3xl flex-col gap-3">
              {turns.map((turn) => {
                if (turn.kind === 'user') {
                  return (
                    <li key={turn.key} className="flex justify-end">
                      <div className="max-w-[85%] rounded-3xl rounded-br-lg bg-nav-on px-4 py-2.5 text-[15px] whitespace-pre-wrap text-on-nav-on">{turn.msg.content}</div>
                    </li>
                  )
                }
                if (turn.kind === 'assistant') {
                  return (
                    <li key={turn.key} className="flex justify-start">
                      <div className="max-w-[85%] rounded-3xl rounded-bl-lg bg-bg px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap">{renderInlineMarkdown(turn.msg.content)}</div>
                    </li>
                  )
                }
                if (turn.kind === 'tool') {
                  const err = turn.inv.status === 'error'
                  return (
                    <li key={turn.key} className="flex justify-start">
                      <span className={clsx(
                        'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold',
                        err ? 'bg-tint-2 text-danger' : turn.inv.committed ? 'bg-accent/30 text-text' : 'bg-tint-3 text-muted',
                      )}>
                        {err ? <CircleAlert size={13} aria-hidden /> : turn.inv.committed ? <Check size={13} aria-hidden /> : <Wrench size={13} aria-hidden />}
                        {turn.inv.summary}
                      </span>
                    </li>
                  )
                }
                if (turn.kind === 'chips') {
                  return (
                    <li key={turn.key} className="flex flex-wrap gap-2 pl-1">
                      {turn.options.map((o) => (
                        <button key={o} type="button" disabled={sending} onClick={() => void send(o)} className="min-h-10 rounded-full border-2 border-brand px-4 text-sm font-semibold text-brand disabled:opacity-50">
                          {o}
                        </button>
                      ))}
                    </li>
                  )
                }
                const f = turn.inv.proposed_event!
                return (
                  <li key={turn.key} className="flex justify-start">
                    <div className="w-full max-w-md rounded-3xl bg-hero p-4 text-[#FFF4E6]">
                      <div className="text-xs font-semibold tracking-[0.08em] text-hero-muted uppercase">{t('chat.proposed_event')}</div>
                      <div className="mt-1 font-display text-lg font-bold">{f.title}</div>
                      <div className="text-sm text-[#E6E0FF]">{proposalBody(f)}</div>
                      {turn.state === 'pending' && (
                        <div className="mt-3 flex gap-2">
                          <button type="button" onClick={() => void createProposal(turn.key, f)} className="h-10 rounded-full bg-accent px-4 text-sm font-semibold text-on-accent">{t('chat.create')}</button>
                          <button type="button" onClick={() => setProposal(turn.key, 'cancelled')} className="h-10 rounded-full px-4 text-sm font-semibold text-hero-muted hover:text-[#FFF4E6]">{t('common.cancel')}</button>
                        </div>
                      )}
                      {turn.state === 'creating' && <div className="mt-3 text-sm text-hero-muted">{t('chat.creating')}</div>}
                      {turn.state === 'created' && <div className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-accent"><Check size={15} aria-hidden />{t('chat.added_to_calendar')}</div>}
                      {turn.state === 'cancelled' && <div className="mt-3 text-sm text-hero-muted">{t('chat.cancelled')}</div>}
                    </div>
                  </li>
                )
              })}
              {sending && (
                <li className="flex justify-start">
                  <span className="rounded-3xl rounded-bl-lg bg-bg px-4 py-2.5 text-[15px] text-muted italic">{t('chat.thinking')}</span>
                </li>
              )}
            </ol>
          )}
          <div ref={endRef} />
        </div>

        {undo && (
          <div role="status" className="mx-4 mb-2 flex items-center gap-3 rounded-2xl bg-nav-on px-4 py-2.5 text-sm text-on-nav-on sm:mx-8">
            <Check size={16} aria-hidden className="shrink-0" />
            <span className="flex-1">{undo.message}</span>
            <button type="button" onClick={() => void doUndo()} className="font-semibold underline underline-offset-4">{t('chat.undo')}</button>
            <button type="button" onClick={() => setUndo(null)} aria-label={t('common.dismiss')} className="-m-1 flex size-9 items-center justify-center rounded-full"><X size={16} aria-hidden /></button>
          </div>
        )}
        {error && <p role="alert" className="mx-4 mb-2 rounded-2xl bg-tint-2 px-4 py-2.5 text-sm text-danger sm:mx-8">{error}</p>}

        <form onSubmit={onSubmit} className="flex items-end gap-2 border-t border-line p-3 sm:p-4">
          <label htmlFor="coach-input" className="sr-only">{t('chat.composer_placeholder')}</label>
          <textarea
            id="coach-input"
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                e.currentTarget.form?.requestSubmit()
              }
            }}
            placeholder={t('chat.composer_placeholder')}
            className="max-h-40 min-h-12 flex-1 resize-none rounded-3xl border border-line bg-bg px-4 py-3 text-[15px] outline-none field-sizing-content focus:border-brand focus:ring-2 focus:ring-brand/25"
          />
          <button type="submit" disabled={sending || !input.trim()} aria-label={t('chat.send')} className="flex size-12 shrink-0 items-center justify-center rounded-full bg-nav-on text-on-nav-on disabled:opacity-40">
            <ArrowUp size={20} aria-hidden />
          </button>
        </form>
      </section>

      {confirmReset && (
        <ConfirmDialog
          title={t('chat.reset_title')}
          body={t('chat.reset_body')}
          confirmLabel={t('chat.start_fresh')}
          cancelLabel={t('common.cancel')}
          onConfirm={() => void doReset()}
          onCancel={() => setConfirmReset(false)}
        />
      )}
    </main>
  )
}
