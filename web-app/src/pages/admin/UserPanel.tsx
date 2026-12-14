import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ConfirmDialog, Modal } from '@/components/Modal'
import { buttonClass, fieldClass } from '@/components/styles'
import { api, ApiError } from '@/lib/api'
import type { ActivityKind, AdminUserSummary } from '@/lib/types'
import { ActivityChart } from './ActivityChart'
import { INSTALL_LABEL, timeAgo } from './format'

const KIND_LABEL: Record<ActivityKind, string> = {
  sleep: 'admin.event_sleep',
  focus: 'admin.event_focus',
  checklist_added: 'admin.event_checklist_added',
  checklist_done: 'admin.event_checklist_done',
  calendar: 'admin.event_calendar',
  ai: 'admin.event_ai',
  alarm: 'admin.event_alarm',
}

const localTime = (iso: string, lang: string) =>
  new Date(iso).toLocaleString(lang, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

type Dialog = 'revoke' | 'suspend' | 'unsuspend' | 'delete' | null

export function UserPanel({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['admin', 'summary', id], queryFn: () => api.get<AdminUserSummary>(`/admin/users/${id}/summary`) })
  const [dialog, setDialog] = useState<Dialog>(null)
  const [done, setDone] = useState<string | null>(null)

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['admin', 'summary', id] })
    void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
    void qc.invalidateQueries({ queryKey: ['admin', 'metrics'] })
  }
  const action = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown; okKey: string }) => api.post(`/admin/users/${id}/${path}`, body),
    onSuccess: (_d, v) => {
      setDialog(null)
      if (v.path === 'delete') {
        refresh()
        onDeleted()
        return
      }
      setDone(t(v.okKey))
      refresh()
    },
  })

  if (q.isPending) return <p className="pb-3 pl-7 text-sm text-muted">{t('admin.loading_summary')}</p>
  if (q.error) {
    const st = q.error instanceof ApiError ? q.error.status : 0
    return <p className="pb-3 pl-7 text-sm text-danger">{t('admin.summary_load_error', { status: st, error: q.error.message })}</p>
  }
  const s = q.data
  const groups: { title: string; note?: string; rows: [string, string | number][] }[] = [
    {
      title: 'admin.group_account',
      rows: [
        ['admin.joined', s.created_at.slice(0, 10)],
        ['admin.last_seen', s.last_seen_at ? timeAgo(s.last_seen_at, lang) : t('admin.never')],
        ['admin.verified', s.email_verified ? t('admin.yes') : t('admin.no')],
        ['admin.pro', s.is_pro ? t('admin.yes') : t('admin.no')],
        ['admin.timezone', s.timezone],
      ],
    },
    {
      title: 'admin.group_device',
      rows: [
        ['admin.platform', s.last_client ? t(`admin.client_${s.last_client}`) : '—'],
        ['admin.app_version', s.app_version ?? t('admin.unknown')],
        ['admin.install_source', s.install_source ? t(INSTALL_LABEL[s.install_source]) : t('admin.unknown')],
        ['admin.device', s.device_model ?? t('admin.unknown')],
        ['admin.os', s.os_version ?? t('admin.unknown')],
      ],
    },
    {
      title: 'admin.group_stored',
      note: 'admin.group_stored_note',
      rows: [
        ['admin.sleep_records', s.sleep_record_count],
        ['admin.focus_sessions', s.session_count],
        ['admin.checklist_items', s.checklist_item_count],
        ['admin.calendar_events', s.calendar_event_count],
        ['admin.alarms', s.alarm_count],
      ],
    },
  ]

  return (
    <div className="mb-3 ml-7 flex flex-col gap-5 rounded-2xl bg-bg p-4">
      {s.suspended_at && (
        <p role="status" className="rounded-xl bg-tint-2 px-3 py-2 text-sm font-semibold text-danger">
          {t('admin.suspended_since', { date: localTime(s.suspended_at, lang) })}
          {s.suspended_reason && <span className="font-normal"> — {s.suspended_reason}</span>}
        </p>
      )}

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4">
        {groups.map((g) => (
          <FactGroup key={g.title} title={t(g.title)} note={g.note && t(g.note)} rows={g.rows.map(([k, v]) => [t(k), v])} />
        ))}
        <AiUsage s={s} onSaved={refresh} />
      </div>

      <ActivityChart days={s.daily_activity} />

      <section className="flex flex-col gap-2" aria-labelledby={`recent-${id}`}>
        <h3 id={`recent-${id}`} className="font-display text-base font-bold">{t('admin.recent_activity')}</h3>
        {s.recent_activity.length === 0 ? <p className="text-sm text-muted">{t('admin.no_activity')}</p> : (
          <ol className="flex max-h-64 flex-col overflow-y-auto text-sm">
            {s.recent_activity.map((e, i) => (
              <li key={i} className="flex justify-between gap-3 border-t border-line py-1.5 first:border-t-0">
                <span>{t(KIND_LABEL[e.kind], { count: e.n })}</span>
                <span className="text-muted tabular-nums" title={e.at}>{localTime(e.at, lang)}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => setDialog('revoke')} disabled={action.isPending} className={buttonClass.dangerGhost}>
          {t('admin.revoke_tokens')}
        </button>
        {!s.is_admin && (s.suspended_at ? (
          <button type="button" onClick={() => setDialog('unsuspend')} disabled={action.isPending} className={buttonClass.outline}>
            {t('admin.unsuspend')}
          </button>
        ) : (
          <button type="button" onClick={() => setDialog('suspend')} disabled={action.isPending} className={buttonClass.dangerGhost}>
            {t('admin.suspend')}
          </button>
        ))}
        {!s.is_admin && (
          <button type="button" onClick={() => setDialog('delete')} disabled={action.isPending} className={buttonClass.danger}>
            {t('admin.delete_account')}
          </button>
        )}
        {done && !action.isPending && <span role="status" className="text-sm font-semibold">{done}</span>}
        {action.error && !dialog && <span role="alert" className="text-sm text-danger">{action.error.message}</span>}
      </div>

      {dialog === 'revoke' && (
        <ConfirmDialog
          title={t('admin.revoke_tokens')}
          body={t('admin.revoke_confirm')}
          confirmLabel={t('admin.revoke_tokens')}
          cancelLabel={t('common.cancel')}
          danger
          onConfirm={() => action.mutate({ path: 'revoke-tokens', okKey: 'admin.tokens_revoked' })}
          onCancel={() => setDialog(null)}
        />
      )}
      {dialog === 'unsuspend' && (
        <ConfirmDialog
          title={t('admin.unsuspend')}
          body={t('admin.unsuspend_confirm', { email: s.email })}
          confirmLabel={t('admin.unsuspend')}
          cancelLabel={t('common.cancel')}
          onConfirm={() => action.mutate({ path: 'unsuspend', okKey: 'admin.unsuspended' })}
          onCancel={() => setDialog(null)}
        />
      )}
      {dialog === 'suspend' && (
        <SuspendDialog
          email={s.email}
          pending={action.isPending}
          error={action.error?.message}
          onConfirm={(reason) => action.mutate({ path: 'suspend', body: { reason }, okKey: 'admin.suspended_ok' })}
          onCancel={() => { action.reset(); setDialog(null) }}
        />
      )}
      {dialog === 'delete' && (
        <DeleteDialog
          email={s.email}
          pending={action.isPending}
          error={action.error?.message}
          onConfirm={(confirm_email) => action.mutate({ path: 'delete', body: { confirm_email }, okKey: '' })}
          onCancel={() => { action.reset(); setDialog(null) }}
        />
      )}
    </div>
  )
}

function SuspendDialog({ email, pending, error, onConfirm, onCancel }: {
  email: string; pending: boolean; error?: string; onConfirm: (reason: string) => void; onCancel: () => void
}) {
  const { t } = useTranslation()
  const [reason, setReason] = useState('')
  return (
    <Modal onClose={onCancel} labelledBy="suspend-title" className="max-w-md">
      <h2 id="suspend-title" className="font-display text-xl font-bold">{t('admin.suspend')}</h2>
      <p className="mt-2 text-[15px] text-muted">{t('admin.suspend_confirm', { email })}</p>
      <label className="mt-4 block text-sm font-semibold">
        {t('admin.suspend_reason')}
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} className={fieldClass} />
      </label>
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onCancel} className={buttonClass.ghost}>{t('common.cancel')}</button>
        <button type="button" onClick={() => onConfirm(reason)} disabled={pending} className={buttonClass.danger}>
          {pending ? t('admin.working') : t('admin.suspend')}
        </button>
      </div>
    </Modal>
  )
}

function DeleteDialog({ email, pending, error, onConfirm, onCancel }: {
  email: string; pending: boolean; error?: string; onConfirm: (typed: string) => void; onCancel: () => void
}) {
  const { t } = useTranslation()
  const [typed, setTyped] = useState('')
  const matches = typed.trim().toLowerCase() === email.toLowerCase()
  return (
    <Modal onClose={onCancel} labelledBy="delete-title" className="max-w-md">
      <h2 id="delete-title" className="font-display text-xl font-bold">{t('admin.delete_account')}</h2>
      <p className="mt-2 text-[15px] text-muted">{t('admin.delete_confirm')}</p>
      <label className="mt-4 block text-sm font-semibold">
        {t('admin.delete_type_email', { email })}
        <input type="text" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} className={fieldClass} />
      </label>
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onCancel} className={buttonClass.ghost}>{t('common.cancel')}</button>
        <button type="button" onClick={() => onConfirm(typed)} disabled={!matches || pending} className={buttonClass.danger}>
          {pending ? t('admin.working') : t('admin.delete_forever')}
        </button>
      </div>
    </Modal>
  )
}

function FactGroup({ title, note, rows, children }: {
  title: string; note?: string; rows: [string, string | number][]; children?: ReactNode
}) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">{title}</h3>
      {note && <p className="-mt-1 text-xs text-muted">{note}</p>}
      <dl className="flex flex-col gap-1 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3">
            <dt className="text-muted">{k}</dt><dd className="truncate text-right font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {children}
    </section>
  )
}

const MAX_AI_LIMIT = 1000

/** AI usage by period + the per-user daily limit editor. */
function AiUsage({ s, onSaved }: { s: AdminUserSummary; onSaved: () => void }) {
  const { t } = useTranslation()
  const limit = s.ai_daily_limit ?? s.ai_default_limit
  const [draft, setDraft] = useState(String(limit))
  const save = useMutation({
    mutationFn: (value: number | null) => api.post(`/admin/users/${s.id}/ai-limit`, { limit: value }),
    onSuccess: (_d, value) => { setDraft(String(value ?? s.ai_default_limit)); onSaved() },
  })
  const n = Number(draft)
  const valid = draft.trim() !== '' && Number.isInteger(n) && n >= 0 && n <= MAX_AI_LIMIT
  const usd = (v: number) => `$${v.toFixed(2)}`
  return (
    <FactGroup
      title={t('admin.group_ai')}
      note={t('admin.ai_cost_note')}
      rows={[
        [t('admin.ai_today'), `${s.ai_requests_today} / ${limit}`],
        [t('admin.ai_30d'), `${s.ai_requests_30d} · ${usd(s.ai_estimated_cost_30d_usd)}`],
        [t('admin.ai_all_time'), `${s.ai_requests_total} · ${usd(s.ai_estimated_cost_usd)}`],
      ]}
    >
      <form
        className="mt-2 flex flex-col gap-1.5"
        onSubmit={(e) => { e.preventDefault(); if (valid) save.mutate(n) }}
      >
        <label htmlFor={`ai-limit-${s.id}`} className="text-sm font-semibold">
          {t('admin.ai_daily_limit')}{' '}
          <span className="font-normal text-muted">
            {s.ai_daily_limit === null ? t('admin.ai_limit_default') : t('admin.ai_limit_custom', { n: s.ai_default_limit })}
          </span>
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            id={`ai-limit-${s.id}`}
            type="number"
            inputMode="numeric"
            min={0}
            max={MAX_AI_LIMIT}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="h-10 w-24 rounded-full border border-line bg-card px-4 text-sm text-text outline-none focus:border-brand"
          />
          <button type="submit" disabled={!valid || save.isPending || n === s.ai_daily_limit} className="h-10 rounded-full bg-nav-on px-4 text-sm font-semibold text-on-nav-on disabled:opacity-50">
            {t('common.save')}
          </button>
          {s.ai_daily_limit !== null && (
            <button type="button" onClick={() => save.mutate(null)} disabled={save.isPending} className="h-10 px-2 text-sm font-semibold text-brand hover:underline">
              {t('admin.ai_limit_reset')}
            </button>
          )}
        </div>
        {!valid && <p className="text-xs text-danger">{t('admin.ai_limit_invalid', { max: MAX_AI_LIMIT })}</p>}
        {save.error && <p role="alert" className="text-xs text-danger">{save.error.message}</p>}
      </form>
    </FactGroup>
  )
}
