import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import clsx from 'clsx'
import { Eyebrow, Tile } from '@/components/Tile'
import { RangeToggle } from '@/components/RangeToggle'
import { RANGES } from '@/lib/ranges'
import { addDays, fmtMinutes, isoDate } from '@/lib/dates'
import { useSessionStats, useSessions } from '@/lib/queries'
import type { ProductivitySession } from '@/lib/types'
import { useToday } from '@/lib/clock'

export function Focus() {
  const { t, i18n } = useTranslation()
  const today = useToday()
  const [rangeIdx, setRangeIdx] = useState(1)
  const range = RANGES[rangeIdx]
  const start = addDays(today, -(range.days - 1))
  const sessions = useSessions(start, today)
  const stats = useSessionStats(range.stats)

  const list = sessions.data ?? []
  const completed = list.filter((s) => s.completed)
  const rangeMinutes = completed.reduce((a, s) => a + s.duration_minutes, 0)
  const st = stats.data
  const dayFmt = new Intl.DateTimeFormat(i18n.language, { weekday: 'short', day: 'numeric', month: 'short' })

  return (
    <main className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3 pt-2">
        <div>
          <h1 className="font-display text-4xl leading-[1.05] font-bold tracking-tighter text-brand sm:text-[52px]">{t('nav.focus')}</h1>
          <p className="mt-2 text-[15px] text-muted">{t('foc.daily_sub', { days: range.days })}</p>
        </div>
        <RangeToggle value={rangeIdx} onChange={setRangeIdx} />
      </div>

      {(sessions.error || stats.error) && (
        <p role="alert" className="rounded-3xl bg-tint-2 px-5 py-4 text-[15px] text-danger">{(sessions.error ?? stats.error)!.message}</p>
      )}

      <section aria-label="Summary" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Tile className="flex flex-col gap-2 bg-hero text-[#FFF4E6]">
          <Eyebrow className="text-hero-muted">{t('foc.stat_focus_range')}</Eyebrow>
          <div className="font-display text-[34px] font-bold tracking-tighter sm:text-5xl">{sessions.data ? fmtMinutes(rangeMinutes) : '—'}</div>
          <div className="text-sm text-hero-muted">{t('common.sessions', { count: completed.length })}</div>
        </Tile>
        <Tile className="flex flex-col gap-2 bg-accent text-on-accent">
          <Eyebrow>{t('common.today')}</Eyebrow>
          <div className="font-display text-[34px] font-bold tracking-tighter sm:text-5xl">{st ? fmtMinutes(st.total_focus_minutes_today) : '—'}</div>
          <div className="text-sm">{st && t('common.sessions', { count: st.sessions_completed_today })}</div>
        </Tile>
        <Tile className="flex flex-col gap-2 border border-line bg-card">
          <Eyebrow className="text-muted">{t('foc.stat_streak')}</Eyebrow>
          <div className="font-display text-[34px] font-bold tracking-tighter sm:text-5xl">{st ? `${st.current_streak_days}d` : '—'}</div>
          <div className="text-sm text-muted">{st && t('foc.longest', { count: st.longest_streak_days })}</div>
        </Tile>
        <Tile className="flex flex-col gap-2 border border-line bg-card">
          <Eyebrow className="text-muted">{t('foc.stat_avg_pickups')}</Eyebrow>
          <div className="font-display text-[34px] font-bold tracking-tighter sm:text-5xl">{st ? st.avg_phone_pickups_per_session.toFixed(1) : '—'}</div>
          <div className="text-sm text-muted">{st && `${t('foc.per_session')} · ${t('foc.stat_pickups_today')}: ${st.total_phone_pickups_today}`}</div>
        </Tile>
      </section>

      <Tile className="flex flex-col gap-4 border border-line bg-card">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-display text-2xl font-bold">{t('foc.daily_focus')}</h2>
          <div className="flex gap-4 text-sm text-muted">
            <span className="flex items-center gap-2"><span className="size-2.5 rounded-sm bg-brand" aria-hidden />{t('foc.completed')}</span>
            <span className="flex items-center gap-2"><span className="size-2.5 rounded-sm bg-done" aria-hidden />{t('foc.cancelled')}</span>
          </div>
        </div>
        {sessions.isPending ? (
          <div className="h-56 animate-pulse rounded-2xl bg-bg" />
        ) : list.length === 0 ? (
          <p className="py-10 text-center text-[15px] text-muted">{t('foc.no_sessions_range')}</p>
        ) : (
          <DailyChart sessions={list} start={start} days={range.days} dayFmt={dayFmt} />
        )}
      </Tile>

      <div className="flex flex-wrap gap-4">
        <Tile className="flex flex-[1_1_340px] flex-col gap-4 border border-line bg-card">
          <h2 className="font-display text-xl font-bold">{t('foc.top_tags')}</h2>
          {!st || st.top_tags.length === 0 ? (
            <p className="text-[15px] text-muted">{t('foc.no_tags')}</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {st.top_tags.slice(0, 5).map((tag) => (
                <li key={tag.tag} className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="truncate font-semibold">{tag.tag}</span>
                    <span className="shrink-0 text-muted tabular-nums">{fmtMinutes(tag.total_minutes)} · {t('common.sessions', { count: tag.session_count })}</span>
                  </div>
                  <div className="h-2.5 rounded-full bg-bg" aria-hidden>
                    <div className="h-full rounded-full bg-brand" style={{ width: `${(tag.total_minutes / Math.max(1, st.top_tags[0].total_minutes)) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Tile>
        <Tile className="flex flex-[1_1_340px] flex-col gap-4 border border-line bg-card">
          <h2 className="font-display text-xl font-bold">{t('foc.pickups_per_session')}</h2>
          {list.length === 0 ? <p className="text-[15px] text-muted">{t('foc.no_sessions')}</p> : <PickupHistogram sessions={list} />}
        </Tile>
      </div>
    </main>
  )
}

function DailyChart({ sessions, start, days, dayFmt }: { sessions: ProductivitySession[]; start: Date; days: number; dayFmt: Intl.DateTimeFormat }) {
  const { t } = useTranslation()
  const slots = Array.from({ length: days }, (_, i) => {
    const day = isoDate(addDays(start, i))
    const onDay = sessions.filter((s) => isoDate(new Date(s.started_at)) === day)
    const done = onDay.filter((s) => s.completed).reduce((a, s) => a + s.duration_minutes, 0)
    const cancelled = onDay.filter((s) => !s.completed).reduce((a, s) => a + s.duration_minutes, 0)
    return { day, done, cancelled }
  })
  const max = Math.max(30, ...slots.map((s) => s.done + s.cancelled)) * 1.1
  const labelEvery = days <= 7 ? 1 : days <= 30 ? 5 : 15
  return (
    <div className="flex flex-col gap-1.5">
      <div className={clsx('flex h-56 items-end border-b border-line', days > 30 ? 'gap-px' : 'gap-1')}>
        {slots.map(({ day, done, cancelled }) => {
          const date = dayFmt.format(new Date(`${day}T12:00`))
          const label = t('foc.daily_tooltip', { day: date, completed: fmtMinutes(done), cancelled: fmtMinutes(cancelled) })
          const has = done + cancelled > 0
          return (
            <div key={day} tabIndex={has ? 0 : -1} role={has ? 'img' : undefined} aria-label={has ? label : undefined} className="group relative flex h-full flex-1 flex-col justify-end gap-[2px] outline-none">
              {/* completed at the base, cancelled stacked on top; the top segment gets the rounded end */}
              {cancelled > 0 && <div className="w-full rounded-t-[4px] bg-done" style={{ height: `${(cancelled / max) * 100}%` }} />}
              {done > 0 && <div className={clsx('w-full bg-brand', cancelled === 0 && 'rounded-t-[4px]')} style={{ height: `${(done / max) * 100}%` }} />}
              {has && (
                <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-lg bg-nav-on px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap text-on-nav-on group-hover:block group-focus-visible:block">
                  {label}
                </span>
              )}
            </div>
          )
        })}
      </div>
      <div className="flex text-[11px] text-muted" aria-hidden>
        {slots.map(({ day }, i) => (
          <span key={day} className="flex-1 text-center whitespace-nowrap">
            {i % labelEvery === 0 ? (days <= 7 ? dayFmt.format(new Date(`${day}T12:00`)).split(/[ ,]/)[0] : Number(day.slice(8))) : ''}
          </span>
        ))}
      </div>
    </div>
  )
}

function PickupHistogram({ sessions }: { sessions: ProductivitySession[] }) {
  const { t } = useTranslation()
  const buckets = [0, 1, 2, 3, 4, 5].map((k) => sessions.filter((s) => Math.min(5, s.phone_pickups) === k).length)
  const max = Math.max(1, ...buckets)
  return (
    <div className="flex flex-col gap-2">
      <div className="flex h-36 items-end gap-2 border-b border-line">
        {buckets.map((n, k) => (
          <div key={k} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
            <span className="text-xs font-semibold text-muted tabular-nums">{n}</span>
            <div className="w-full rounded-t-[4px] bg-brand" style={{ height: n ? `${Math.max(4, (n / max) * 85)}%` : '0' }} />
          </div>
        ))}
      </div>
      <div className="flex gap-2 text-xs font-semibold text-muted">
        {buckets.map((_, k) => <span key={k} className="flex-1 text-center">{k === 5 ? '5+' : k}</span>)}
      </div>
      <p className="text-center text-xs text-muted">{t('foc.pickups_caption')}</p>
    </div>
  )
}
