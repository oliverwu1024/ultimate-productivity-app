import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ChevronDown, Search } from 'lucide-react'
import clsx from 'clsx'
import { Eyebrow, Tile } from '@/components/Tile'
import { ConfirmDialog } from '@/components/Modal'
import { buttonClass } from '@/components/styles'
import { api, ApiError } from '@/lib/api'
import type { AdminMetrics, AdminStats, AdminUserEntry, AdminUserSummary } from '@/lib/types'

function LoadError({ section, error }: { section: string; error: unknown }) {
  const { t } = useTranslation()
  const status = error instanceof ApiError ? error.status : 0
  return (
    <p role="alert" className="rounded-2xl bg-tint-2 px-4 py-3 text-sm text-danger">
      {t('admin.failed_to_load', { section: t(section) })}{status ? ` (HTTP ${status})` : ''}: {(error as Error).message}
    </p>
  )
}

export function Admin() {
  const { t } = useTranslation()
  const stats = useQuery({ queryKey: ['admin', 'stats'], queryFn: () => api.get<AdminStats>('/admin/stats') })
  const metrics = useQuery({ queryKey: ['admin', 'metrics'], queryFn: () => api.get<AdminMetrics>('/admin/metrics') })
  const users = useQuery({ queryKey: ['admin', 'users'], queryFn: () => api.get<AdminUserEntry[]>('/admin/users') })
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<string | null>(null)

  const s = stats.data
  const m = metrics.data
  const filtered = (users.data ?? []).filter((u) => u.email.toLowerCase().includes(query.trim().toLowerCase()))

  return (
    <main className="flex flex-col gap-5">
      <h1 className="pt-2 font-display text-4xl leading-[1.05] font-bold tracking-tighter text-brand sm:text-[52px]">{t('nav.admin')}</h1>

      {stats.error ? <LoadError section="admin.section_stats" error={stats.error} /> : (
        <>
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Tile className="flex flex-col gap-2 bg-hero text-[#FFF4E6]">
              <Eyebrow className="text-hero-muted">{t('admin.total_users')}</Eyebrow>
              <div className="font-display text-5xl font-bold tracking-tighter">{s?.total_users ?? '—'}</div>
            </Tile>
            <Tile className="flex flex-col gap-2 bg-accent text-on-accent">
              <Eyebrow>{t('admin.signups_7d')}</Eyebrow>
              <div className="font-display text-5xl font-bold tracking-tighter">{s?.signups_last_7d ?? '—'}</div>
            </Tile>
            <Tile className="flex flex-col gap-2 border border-line bg-card">
              <Eyebrow className="text-muted">{t('admin.signups_30d')}</Eyebrow>
              <div className="font-display text-5xl font-bold tracking-tighter">{s?.signups_last_30d ?? '—'}</div>
            </Tile>
          </section>
          {s && (
            <Tile className="flex flex-col gap-4 border border-line bg-card">
              <h2 className="font-display text-xl font-bold">{t('admin.daily_signups')}</h2>
              <SignupBars days={s.signups_by_day} />
            </Tile>
          )}
        </>
      )}

      <Tile className="flex flex-col gap-4 border border-line bg-card">
        <h2 className="font-display text-xl font-bold">{t('admin.activity')}</h2>
        {metrics.error ? <LoadError section="admin.section_metrics" error={metrics.error} /> : !m ? (
          <p className="text-muted">{t('admin.loading_metrics')}</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {[
                ['admin.dau', m.active_users.dau],
                ['admin.wau', m.active_users.wau],
                ['admin.mau', m.active_users.mau],
                ['admin.sleep_adoption', `${m.sleep_adoption_pct.toFixed(0)}%`],
                ['admin.verified', `${m.user_counts.verified} / ${m.user_counts.total}`],
                ['admin.pro', m.user_counts.pro],
                ['admin.ai_requests_7d', m.ai_requests_7d],
                ['admin.ai_cost_7d', `$${m.ai_estimated_cost_7d_usd.toFixed(2)}`],
              ].map(([k, v]) => (
                <div key={k} className="rounded-2xl bg-bg px-4 py-3">
                  <div className="text-xs font-semibold tracking-wide text-muted uppercase">{t(k as string)}</div>
                  <div className="mt-1 font-display text-2xl font-bold">{v}</div>
                </div>
              ))}
            </div>
            <h3 className="font-display text-lg font-bold">{t('admin.top_ai_users')}</h3>
            {m.top_ai_users_7d.length === 0 ? <p className="text-sm text-muted">{t('admin.no_ai_usage')}</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs font-semibold text-muted uppercase">
                    <tr><th className="py-2 pr-4">{t('auth.email')}</th><th className="py-2 text-right">{t('admin.requests')}</th><th className="py-2 pl-4 text-right">{t('admin.cost_est')}</th></tr>
                  </thead>
                  <tbody>
                    {m.top_ai_users_7d.map((u) => (
                      <tr key={u.user_id} className="border-t border-line">
                        <td className="py-2 pr-4">{u.email}</td>
                        <td className="py-2 text-right tabular-nums">{u.requests}</td>
                        <td className="py-2 pl-4 text-right tabular-nums">${u.estimated_cost_usd.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </Tile>

      <Tile className="flex flex-col gap-4 border border-line bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-xl font-bold">
            {t('admin.users')} {users.data && <span className="text-base font-semibold text-muted">· {t('admin.users', { count: filtered.length })}</span>}
          </h2>
          <label className="relative">
            <span className="sr-only">{t('auth.email')}</span>
            <Search size={16} aria-hidden className="absolute top-1/2 left-3.5 -translate-y-1/2 text-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('auth.email')}
              className="h-11 w-64 rounded-full border border-line bg-bg pr-4 pl-10 text-sm outline-none focus:border-brand"
            />
          </label>
        </div>
        {users.error ? <LoadError section="admin.section_users" error={users.error} /> : !users.data ? (
          <p className="text-muted">{t('admin.loading_users')}</p>
        ) : (
          <ul className="flex flex-col">
            {filtered.map((u) => (
              <li key={u.id} className="border-t border-line first:border-t-0">
                <button
                  type="button"
                  aria-expanded={open === u.id}
                  onClick={() => setOpen((o) => (o === u.id ? null : u.id))}
                  className="flex min-h-12 w-full items-center gap-3 py-2 text-left text-sm hover:text-brand"
                >
                  <ChevronDown size={16} aria-hidden className={clsx('shrink-0 text-muted transition-transform', open !== u.id && '-rotate-90')} />
                  <span className="flex-1 truncate font-medium">{u.email}</span>
                  {u.is_admin && <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-bold text-on-accent">{t('admin.badge_admin')}</span>}
                  <span className="text-muted tabular-nums">{u.created_at.slice(0, 10)}</span>
                </button>
                {open === u.id && <UserSummary id={u.id} />}
              </li>
            ))}
          </ul>
        )}
      </Tile>
    </main>
  )
}

function SignupBars({ days }: { days: { date: string; count: number }[] }) {
  const max = Math.max(1, ...days.map((d) => d.count))
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex h-32 items-end gap-px border-b border-line">
        {days.map((d) => (
          <div key={d.date} tabIndex={0} role="img" aria-label={`${d.date}: ${d.count}`} className="group relative flex h-full flex-1 items-end outline-none">
            <div className="w-full rounded-t-[3px] bg-brand group-hover:opacity-80" style={{ height: d.count ? `${Math.max(4, (d.count / max) * 100)}%` : '0' }} />
            <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-lg bg-nav-on px-2 py-1 text-xs font-semibold whitespace-nowrap text-on-nav-on group-hover:block group-focus-visible:block">{d.date}: {d.count}</span>
          </div>
        ))}
      </div>
      <div className="flex justify-between text-[11px] text-muted">
        <span>{days[0]?.date}</span><span>{days[days.length - 1]?.date}</span>
      </div>
    </div>
  )
}

function UserSummary({ id }: { id: string }) {
  const { t } = useTranslation()
  const q = useQuery({ queryKey: ['admin', 'summary', id], queryFn: () => api.get<AdminUserSummary>(`/admin/users/${id}/summary`) })
  const revoke = useMutation({ mutationFn: () => api.post(`/admin/users/${id}/revoke-tokens`) })
  const [confirm, setConfirm] = useState(false)

  if (q.isPending) return <p className="pb-3 pl-7 text-sm text-muted">{t('admin.loading_summary')}</p>
  if (q.error) {
    const st = q.error instanceof ApiError ? q.error.status : 0
    return <p className="pb-3 pl-7 text-sm text-danger">{t('admin.summary_load_error', { status: st, error: q.error.message })}</p>
  }
  const s = q.data
  const facts: [string, string | number][] = [
    ['admin.verified', s.email_verified ? t('admin.yes') : t('admin.no')],
    ['admin.pro', s.is_pro ? t('admin.yes') : t('admin.no')],
    ['admin.timezone', s.timezone],
    ['admin.last_activity', s.last_activity_at ? `${s.last_activity_at.slice(0, 16).replace('T', ' ')} UTC` : t('admin.never')],
    ['admin.sleep_records', s.sleep_record_count],
    ['admin.focus_sessions', s.session_count],
    ['admin.checklist_items', s.checklist_item_count],
    ['admin.calendar_events', s.calendar_event_count],
    ['admin.alarms', s.alarm_count],
    ['admin.ai_requests', s.ai_requests_total],
    ['admin.ai_input_tokens', s.ai_input_tokens_total],
    ['admin.ai_cost_est', `$${s.ai_estimated_cost_usd.toFixed(2)}`],
  ]
  return (
    <div className="mb-3 ml-7 flex flex-col gap-3 rounded-2xl bg-bg p-4">
      <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {facts.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3">
            <dt className="text-muted">{t(k)}</dt><dd className="font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => setConfirm(true)} disabled={revoke.isPending} className={buttonClass.dangerGhost}>
          {revoke.isPending ? t('admin.revoking') : t('admin.revoke_tokens')}
        </button>
        {revoke.isSuccess && <span role="status" className="text-sm font-semibold">{t('admin.tokens_revoked')}</span>}
        {revoke.error && <span role="alert" className="text-sm text-danger">{revoke.error.message}</span>}
      </div>
      {confirm && (
        <ConfirmDialog
          title={t('admin.revoke_tokens')}
          body={t('admin.revoke_confirm')}
          confirmLabel={t('admin.revoke_tokens')}
          cancelLabel={t('common.cancel')}
          danger
          onConfirm={() => { setConfirm(false); revoke.mutate() }}
          onCancel={() => setConfirm(false)}
        />
      )}
    </div>
  )
}
