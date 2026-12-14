import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, ChevronDown, Clock, ChevronLeft, ChevronRight, Plus, Sparkles } from 'lucide-react'
import clsx from 'clsx'
import { Eyebrow, Tile } from '@/components/Tile'
import { AiParseDialog } from '@/components/AiParseDialog'
import { buttonClass } from '@/components/Modal'
import { addDays, fmtMinutes, isoDate } from '@/lib/dates'
import { isDoneOn, priorityChip, scheduleLabel, showsOn } from '@/lib/checklist'
import { keys, useChecklist, useToggleChecklist } from '@/lib/queries'
import type { ChecklistItem, ParsedChecklistFields } from '@/lib/types'
import { ItemDialog } from './ItemDialog'

type DialogState = { kind: 'closed' } | { kind: 'add'; prefill?: ParsedChecklistFields } | { kind: 'edit'; item: ChecklistItem }

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const PRIORITY_KEY: Record<number, string> = { 2: 'common.priority_high', 1: 'common.priority_medium', 0: 'common.priority_low' }

export function Checklist() {
  const { t, i18n } = useTranslation()
  const today = useMemo(() => startOfDay(new Date()), [])
  const [day, setDay] = useState(today)
  const [showDone, setShowDone] = useState(false)
  const [dialog, setDialog] = useState<DialogState>({ kind: 'closed' })
  const [aiOpen, setAiOpen] = useState(false)

  // Recurring rows exist once (due_date = their start), so pull a back-window;
  // showsOn() decides what actually appears on `day`.
  const start = addDays(day, -60)
  const end = addDays(day, 7)
  const { data, isPending, error } = useChecklist(start, end)
  const toggle = useToggleChecklist(keys.checklist(isoDate(start), isoDate(end)), day)

  const visible = (data ?? []).filter((i) => showsOn(i, day))
  const open = visible
    .filter((i) => !isDoneOn(i, day))
    .sort((a, b) => b.priority - a.priority || (a.created_at ?? '').localeCompare(b.created_at ?? ''))
  const done = visible
    .filter((i) => isDoneOn(i, day))
    .sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''))
  const pct = visible.length ? Math.round((done.length / visible.length) * 100) : 0
  const minutesLeft = open.reduce((s, i) => s + (i.estimated_minutes ?? 0), 0)

  // Mon–Sun strip for the week holding `day`.
  const monday = addDays(day, -((day.getDay() + 6) % 7))
  const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i))

  const rel = Math.round((day.getTime() - today.getTime()) / 86_400_000)
  const relLabel = rel === 0 ? t('common.today') : rel === 1 ? t('chk.rel_tomorrow') : rel === -1 ? t('chk.rel_yesterday') : null
  const dayLabel = new Intl.DateTimeFormat(i18n.language, { weekday: 'long', day: 'numeric', month: 'long' }).format(day)

  return (
    <main className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3 pt-2">
        <div>
          <h1 className="font-display text-4xl leading-[1.05] font-bold tracking-tighter text-brand sm:text-[52px]">{t('nav.checklist')}</h1>
          <p className="mt-2 text-[15px] text-muted">{dayLabel}{relLabel && ` · ${relLabel}`}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setAiOpen(true)} className={buttonClass.outline}>
            <Sparkles size={17} aria-hidden />{t('common.ai')}
          </button>
          <button type="button" onClick={() => setDialog({ kind: 'add' })} className={buttonClass.primary}>
            <Plus size={18} aria-hidden />{t('chk.add_item')}
          </button>
        </div>
      </div>

      <Tile className="flex items-center gap-1 border border-line bg-card !px-3 !py-3 sm:gap-3 sm:!px-7 sm:!py-4">
        <button type="button" onClick={() => setDay(addDays(day, -1))} aria-label={t('chk.prev_day')} className="flex size-10 shrink-0 items-center justify-center rounded-full text-brand hover:bg-bg sm:size-11">
          <ChevronLeft size={22} aria-hidden />
        </button>
        <div className="flex min-w-0 flex-1 justify-between sm:gap-1">
          {week.map((d) => {
            const selected = d.getTime() === day.getTime()
            const isToday = d.getTime() === today.getTime()
            return (
              <button
                key={d.getTime()}
                type="button"
                aria-pressed={selected}
                onClick={() => setDay(d)}
                className={clsx(
                  'flex min-w-9 flex-1 flex-col items-center gap-0.5 rounded-2xl py-2 transition-colors',
                  selected ? 'bg-nav-on text-on-nav-on' : 'text-muted hover:bg-bg hover:text-text',
                )}
              >
                <span className="text-xs font-semibold uppercase">{new Intl.DateTimeFormat(i18n.language, { weekday: 'short' }).format(d)}</span>
                <span className="font-display text-xl font-bold">{d.getDate()}</span>
                <span className={clsx('size-1.5 rounded-full', isToday ? (selected ? 'bg-accent' : 'bg-danger') : 'bg-transparent')} aria-hidden />
              </button>
            )
          })}
        </div>
        <button type="button" onClick={() => setDay(addDays(day, 1))} aria-label={t('chk.next_day')} className="flex size-10 shrink-0 items-center justify-center rounded-full text-brand hover:bg-bg sm:size-11">
          <ChevronRight size={22} aria-hidden />
        </button>
      </Tile>
      {rel !== 0 && (
        <button type="button" onClick={() => setDay(today)} className="-mt-2 h-11 self-start rounded-full border border-line bg-card px-4 text-sm font-semibold text-brand">
          ← {t('common.today')}
        </button>
      )}

      {error && <p role="alert" className="rounded-3xl bg-tint-2 px-5 py-4 text-[15px] text-danger">{error.message}</p>}

      <div className="flex flex-wrap items-start gap-4">
        <Tile className="flex min-h-80 flex-[2_1_520px] flex-col gap-2 border border-line bg-card">
          {isPending ? (
            <div className="flex flex-col gap-3">
              {[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-bg" />)}
            </div>
          ) : open.length === 0 ? (
            <p className="py-10 text-center text-[15px] text-muted">{t('chk.nothing_open')}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {open.map((item) => (
                <Row key={item.id} item={item} done={false} onToggle={() => toggle.mutate(item)} onEdit={() => setDialog({ kind: 'edit', item })} />
              ))}
            </ul>
          )}

          {done.length > 0 && (
            <div className="mt-3 border-t border-line pt-3">
              <button
                type="button"
                aria-expanded={showDone}
                onClick={() => setShowDone((v) => !v)}
                className="flex min-h-11 items-center gap-2 text-[15px] font-semibold text-muted hover:text-text"
              >
                <ChevronDown size={18} aria-hidden className={clsx('transition-transform', !showDone && '-rotate-90')} />
                {t('chk.completed', { count: done.length })}
              </button>
              {showDone && (
                <ul className="mt-2 flex flex-col gap-2">
                  {done.map((item) => (
                    <Row key={item.id} item={item} done onToggle={() => toggle.mutate(item)} onEdit={() => setDialog({ kind: 'edit', item })} />
                  ))}
                </ul>
              )}
            </div>
          )}
        </Tile>

        <Tile className="flex flex-[1_1_280px] flex-col gap-3 bg-accent text-on-accent">
          <Eyebrow>{relLabel ?? new Intl.DateTimeFormat(i18n.language, { weekday: 'long' }).format(day)}</Eyebrow>
          <div className="font-display text-[64px] leading-none font-bold tracking-tighter">
            {done.length}<span className="text-4xl opacity-60">/{visible.length}</span>
          </div>
          <div className="text-[15px] font-medium">{t('common.progress_done', { done: done.length, total: visible.length })}</div>
          <div className="h-3 overflow-hidden rounded-full bg-[#1A1238]/15" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-[#1A1238] transition-all" style={{ width: `${pct}%` }} />
          </div>
          {minutesLeft > 0 && (
            <div className="flex items-center gap-2 text-[15px] font-medium">
              <Clock size={16} aria-hidden />~{fmtMinutes(minutesLeft)}
            </div>
          )}
        </Tile>
      </div>

      {dialog.kind !== 'closed' && (
        <ItemDialog
          existing={dialog.kind === 'edit' ? dialog.item : undefined}
          prefill={dialog.kind === 'add' ? dialog.prefill : undefined}
          initialDay={day}
          onClose={() => setDialog({ kind: 'closed' })}
        />
      )}
      {aiOpen && (
        <AiParseDialog
          surface="checklist"
          onClose={() => setAiOpen(false)}
          onParsed={(r) => {
            setAiOpen(false)
            setDialog({ kind: 'add', prefill: r.checklist ?? undefined })
          }}
        />
      )}
    </main>
  )
}

function Row({ item, done, onToggle, onEdit }: { item: ChecklistItem; done: boolean; onToggle: () => void; onEdit: () => void }) {
  const { t, i18n } = useTranslation()
  const sched = scheduleLabel(item, t, i18n.language)
  return (
    <li className="flex items-start gap-3 rounded-2xl bg-bg/60 p-3 transition-colors hover:bg-bg">
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={`${t('chk.toggle_complete')}: ${item.title}`}
        onClick={onToggle}
        className={clsx(
          'flex size-11 shrink-0 items-center justify-center rounded-full',
        )}
      >
        <span className={clsx(
          'flex size-6 items-center justify-center rounded-lg border-2',
          done ? 'border-brand bg-brand text-bg' : 'border-muted/60 bg-card hover:border-brand',
        )}>
          {done && <Check size={16} strokeWidth={3} aria-hidden />}
        </span>
      </button>
      <button type="button" onClick={onEdit} className="min-w-0 flex-1 py-2.5 text-left">
        <div className="flex flex-wrap items-center gap-2">
          <span className={clsx('text-[15px] font-semibold', done && 'text-done line-through')}>{item.title}</span>
          <span className={clsx('rounded-full px-2.5 py-0.5 text-[11px] font-bold', priorityChip(item.priority))}>
            {t(PRIORITY_KEY[item.priority] ?? 'common.priority_medium')}
          </span>
          {item.estimated_minutes != null && <span className="text-xs text-muted">{t('chk.est_min', { min: item.estimated_minutes })}</span>}
        </div>
        {item.description && <p className="mt-1 text-sm text-muted">{item.description}</p>}
        {sched && <p className="mt-1 text-xs font-medium text-muted">{sched}</p>}
      </button>
    </li>
  )
}
