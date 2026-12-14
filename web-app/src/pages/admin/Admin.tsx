import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronLeft, ChevronRight, Search } from 'lucide-react'
import clsx from 'clsx'
import { Eyebrow, Tile } from '@/components/Tile'
import { api, ApiError } from '@/lib/api'
import type { AdminMetrics, AdminStats, AdminUserEntry, AdminUserPage } from '@/lib/types'
import { INSTALL_LABEL, timeAgo } from './format'
import { UserPanel } from './UserPanel'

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

  const s = stats.data
  const m = metrics.data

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
            <InstallsAndVersions m={m} />
          </>
        )}
      </Tile>

      <UserList />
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

function InstallsAndVersions({ m }: { m: AdminMetrics }) {
  const { t } = useTranslation()
  const ins = m.installs_30d
  const android = ins.play + ins.apk + ins.other + ins.unknown
  const pct = (n: number) => (android ? ` · ${Math.round((n / android) * 100)}%` : '')
  return (
    <div className="flex flex-col gap-3">
      <h3 className="font-display text-lg font-bold">
        {t('admin.android_installs')} <span className="text-sm font-semibold text-muted">· {t('admin.users', { count: android })}</span>
      </h3>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {([
          ['admin.install_play', ins.play],
          ['admin.install_apk', ins.apk],
          ['admin.install_other', ins.other],
          ['admin.install_unknown', ins.unknown],
        ] as const).map(([k, v]) => (
          <div key={k} className="rounded-2xl bg-bg px-4 py-3">
            <div className="text-xs font-semibold tracking-wide text-muted uppercase">{t(k)}</div>
            <div className="mt-1 font-display text-2xl font-bold">{v}<span className="text-sm font-semibold text-muted">{pct(v)}</span></div>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted">{t('admin.install_note')}</p>
      {m.versions_30d.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs font-semibold text-muted uppercase">
              <tr><th className="py-2 pr-4">{t('admin.app_version')}</th><th className="py-2 text-right">{t('admin.users_col')}</th></tr>
            </thead>
            <tbody>
              {m.versions_30d.map((v) => (
                <tr key={v.version ?? 'unknown'} className="border-t border-line">
                  <td className="py-2 pr-4">{v.version ?? t('admin.version_unknown')}</td>
                  <td className="py-2 text-right tabular-nums">{v.users}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

const PAGE_SIZE = 50

type Filters = { sort: string; client: string; install: string; status: string; inactive: boolean }
const NO_FILTERS: Filters = { sort: 'newest', client: '', install: '', status: '', inactive: false }

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = window.setTimeout(() => setV(value), ms)
    return () => window.clearTimeout(id)
  }, [value, ms])
  return v
}

const selectClass = 'h-11 rounded-full border border-line bg-bg px-4 text-sm text-text outline-none focus:border-brand'

function UserList() {
  const { t, i18n } = useTranslation()
  const [search, setSearch] = useState('')
  const q = useDebounced(search.trim(), 300)
  const [filters, setFilters] = useState<Filters>(NO_FILTERS)
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<string | null>(null)

  const params = new URLSearchParams({ page: String(page), page_size: String(PAGE_SIZE), sort: filters.sort })
  if (q) params.set('q', q)
  if (filters.client) params.set('client', filters.client)
  if (filters.install) params.set('install', filters.install)
  if (filters.status) params.set('status', filters.status)
  if (filters.inactive) params.set('inactive', 'true')
  const users = useQuery({
    queryKey: ['admin', 'users', params.toString()],
    queryFn: () => api.get<AdminUserPage>(`/admin/users?${params}`),
    placeholderData: keepPreviousData,
  })
  const data = users.data
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1
  const from = data && data.total ? (page - 1) * PAGE_SIZE + 1 : 0
  const to = data ? Math.min(page * PAGE_SIZE, data.total) : 0
  // Any change to what's being listed starts again from page 1.
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => { setFilters((f) => ({ ...f, [k]: v })); setPage(1) }
  const fmt = (n: number) => n.toLocaleString(i18n.language)

  return (
    <Tile className="flex flex-col gap-4 border border-line bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl font-bold">
          {t('admin.users')} {data && <span className="text-base font-semibold text-muted">· {t('admin.users', { count: data.total })}</span>}
        </h2>
        <label className="relative">
          <span className="sr-only">{t('admin.search_email')}</span>
          <Search size={16} aria-hidden className="absolute top-1/2 left-3.5 -translate-y-1/2 text-muted" />
          <input
            type="search"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1) }}
            placeholder={t('admin.search_email')}
            className="h-11 w-64 rounded-full border border-line bg-bg pr-4 pl-10 text-sm outline-none focus:border-brand"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label><span className="sr-only">{t('admin.sort')}</span>
          <select value={filters.sort} onChange={(e) => set('sort', e.target.value)} className={selectClass}>
            <option value="newest">{t('admin.sort_newest')}</option>
            <option value="oldest">{t('admin.sort_oldest')}</option>
            <option value="last_seen">{t('admin.sort_last_seen')}</option>
            <option value="active">{t('admin.sort_active')}</option>
          </select>
        </label>
        <label><span className="sr-only">{t('admin.platform')}</span>
          <select value={filters.client} onChange={(e) => set('client', e.target.value)} className={selectClass}>
            <option value="">{t('admin.all_platforms')}</option>
            <option value="android">{t('admin.client_android')}</option>
            <option value="web">{t('admin.client_web')}</option>
          </select>
        </label>
        <label><span className="sr-only">{t('admin.install_source')}</span>
          <select value={filters.install} onChange={(e) => set('install', e.target.value)} className={selectClass}>
            <option value="">{t('admin.all_installs')}</option>
            <option value="play">{t('admin.install_play')}</option>
            <option value="apk">{t('admin.install_apk')}</option>
            <option value="other">{t('admin.install_other')}</option>
            <option value="unknown">{t('admin.install_unknown')}</option>
          </select>
        </label>
        <label><span className="sr-only">{t('admin.status')}</span>
          <select value={filters.status} onChange={(e) => set('status', e.target.value)} className={selectClass}>
            <option value="">{t('admin.all_statuses')}</option>
            <option value="active">{t('admin.status_active')}</option>
            <option value="suspended">{t('admin.status_suspended')}</option>
          </select>
        </label>
        <label className="flex h-11 items-center gap-2 px-2 text-sm">
          <input type="checkbox" checked={filters.inactive} onChange={(e) => set('inactive', e.target.checked)} className="size-4 accent-[var(--brand)]" />
          {t('admin.inactive_30d')}
        </label>
        {(JSON.stringify(filters) !== JSON.stringify(NO_FILTERS) || search) && (
          <button type="button" onClick={() => { setFilters(NO_FILTERS); setSearch(''); setPage(1) }} className="h-11 px-2 text-sm font-semibold text-brand hover:underline">
            {t('admin.clear_filters')}
          </button>
        )}
      </div>

      {users.error ? <LoadError section="admin.section_users" error={users.error} /> : !data ? (
        <p className="text-muted">{t('admin.loading_users')}</p>
      ) : data.users.length === 0 ? (
        <p className="py-4 text-muted">{t('admin.no_users_match')}</p>
      ) : (
        <ul className={clsx('flex flex-col transition-opacity', users.isPlaceholderData && 'opacity-60')}>
          {data.users.map((u) => (
            <li key={u.id} className="border-t border-line first:border-t-0">
              <UserRow u={u} open={open === u.id} onToggle={() => setOpen((o) => (o === u.id ? null : u.id))} />
              {open === u.id && <UserPanel id={u.id} onDeleted={() => setOpen(null)} />}
            </li>
          ))}
        </ul>
      )}

      {data && data.total > 0 && (
        <nav aria-label={t('admin.pagination')} className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3 text-sm">
          <span className="text-muted tabular-nums">{t('admin.range_of', { from: fmt(from), to: fmt(to), total: fmt(data.total) })}</span>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setPage((p) => p - 1)} disabled={page <= 1} aria-label={t('admin.prev_page')}
              className="flex size-11 items-center justify-center rounded-full hover:bg-bg disabled:opacity-40">
              <ChevronLeft size={18} aria-hidden />
            </button>
            <span className="px-2 tabular-nums">{t('admin.page_of', { page: fmt(page), pages: fmt(pages) })}</span>
            <button type="button" onClick={() => setPage((p) => p + 1)} disabled={page >= pages} aria-label={t('admin.next_page')}
              className="flex size-11 items-center justify-center rounded-full hover:bg-bg disabled:opacity-40">
              <ChevronRight size={18} aria-hidden />
            </button>
          </div>
        </nav>
      )}
    </Tile>
  )
}

function UserRow({ u, open, onToggle }: { u: AdminUserEntry; open: boolean; onToggle: () => void }) {
  const { t, i18n } = useTranslation()
  const build = [
    u.last_client ? t(`admin.client_${u.last_client}`) : null,
    u.app_version,
    u.install_source ? t(INSTALL_LABEL[u.install_source]) : null,
  ].filter(Boolean).join(' · ')
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="flex min-h-14 w-full flex-wrap items-center gap-x-3 gap-y-1 py-2 text-left text-sm hover:text-brand"
    >
      <ChevronDown size={16} aria-hidden className={clsx('shrink-0 text-muted transition-transform', !open && '-rotate-90')} />
      <span className="flex min-w-0 flex-1 basis-48 items-center gap-2">
        <span className="truncate font-medium">{u.email}</span>
        {u.is_admin && <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-bold text-on-accent">{t('admin.badge_admin')}</span>}
        {u.is_pro && <span className="rounded-full bg-tint-3 px-2 py-0.5 text-[11px] font-bold">{t('admin.pro')}</span>}
        {u.suspended && <span className="rounded-full bg-danger px-2 py-0.5 text-[11px] font-bold text-white dark:text-[#1A1238]">{t('admin.badge_suspended')}</span>}
      </span>
      <span className="w-full truncate pl-7 text-xs text-muted sm:w-60 sm:pl-0">{build || '—'}</span>
      <span className="w-28 text-xs text-muted sm:text-right" title={u.last_seen_at ?? undefined}>
        {u.last_seen_at ? timeAgo(u.last_seen_at, i18n.language) : t('admin.never')}
      </span>
      <span className="w-20 text-right text-xs tabular-nums" title={t('admin.events_30d')}>{t('admin.events_short', { count: u.events_30d })}</span>
    </button>
  )
}
