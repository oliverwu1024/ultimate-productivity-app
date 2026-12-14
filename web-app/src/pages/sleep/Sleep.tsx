import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import clsx from 'clsx'
import { Eyebrow, Tile } from '@/components/Tile'
import { addDays, fmtMinutes, hhmm, isoDate } from '@/lib/dates'
import { sleepDay, sleepMinutes } from '@/lib/sleep'
import { useSleep, useSleepStats } from '@/lib/queries'
import type { SleepRecord } from '@/lib/types'
import { SleepSounds } from './SleepSounds'

const RANGES = [
  { key: 'common.range_week', days: 7, stats: 'week' },
  { key: 'common.range_month', days: 30, stats: 'month' },
  { key: 'common.range_90d', days: 90, stats: 'month' },
] as const

export function Sleep() {
  const { t, i18n } = useTranslation()
  const today = useMemo(() => new Date(new Date().setHours(0, 0, 0, 0)), [])
  const [rangeIdx, setRangeIdx] = useState(1)
  const range = RANGES[rangeIdx]
  const start = addDays(today, -(range.days - 1))
  const records = useSleep(start, today)
  const stats = useSleepStats(range.stats)

  const nights = (records.data ?? []).filter((r) => !r.is_nap)
  const latest = nights.reduce<SleepRecord | undefined>((b, r) => (!b || r.actual_wake_time > b.actual_wake_time ? r : b), undefined)
  const target = stats.data?.sleep_target_minutes ?? 480

  // One slot per sleep-day in range; the latest record wins if a day has two.
  const slots = Array.from({ length: range.days }, (_, i) => {
    const day = isoDate(addDays(start, i))
    const recs = nights.filter((r) => sleepDay(r.actual_bedtime) === day)
    const rec = recs.sort((a, b) => b.actual_wake_time.localeCompare(a.actual_wake_time))[0]
    return { day, rec }
  })
  const s = stats.data
  const dayFmt = new Intl.DateTimeFormat(i18n.language, { weekday: 'short', day: 'numeric', month: 'short' })

  return (
    <main className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3 pt-2">
        <div>
          <h1 className="font-display text-4xl leading-[1.05] font-bold tracking-tighter text-brand sm:text-[52px]">{t('nav.sleep')}</h1>
          <p className="mt-2 text-[15px] text-muted">{t('slp.last_n_nights', { count: range.days })}</p>
        </div>
        <div role="group" className="flex gap-1 rounded-full border border-line bg-card p-1.5">
          {RANGES.map((r, i) => (
            <button
              key={r.key}
              type="button"
              aria-pressed={i === rangeIdx}
              onClick={() => setRangeIdx(i)}
              className={clsx('min-h-9.5 rounded-full px-4 text-sm font-semibold', i === rangeIdx ? 'bg-nav-on text-on-nav-on' : 'text-muted hover:text-text')}
            >
              {t(r.key)}
            </button>
          ))}
        </div>
      </div>

      {(records.error || stats.error) && (
        <p role="alert" className="rounded-3xl bg-tint-2 px-5 py-4 text-[15px] text-danger">{(records.error ?? stats.error)!.message}</p>
      )}

      <section aria-label="Summary" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Tile className="flex flex-col gap-2 bg-hero text-[#FFF4E6]">
          <Eyebrow className="text-hero-muted">{t('slp.stat_avg_duration')}</Eyebrow>
          <div className="font-display text-[34px] font-bold tracking-tighter sm:text-5xl">{s ? fmtMinutes(s.avg_duration_minutes) : '—'}</div>
          <div className="text-sm text-hero-muted">{t('slp.stat_target', { value: fmtMinutes(target) })}</div>
        </Tile>
        <Tile className="flex flex-col gap-2 bg-accent text-on-accent">
          <Eyebrow>{t('slp.stat_avg_quality')}</Eyebrow>
          <div className="font-display text-[34px] font-bold tracking-tighter sm:text-5xl">
            {s && s.total_records > 0 ? s.avg_quality.toFixed(1) : '—'}<span className="text-2xl opacity-60">/5</span>
          </div>
        </Tile>
        <Tile className="flex flex-col gap-2 border border-line bg-card">
          <Eyebrow className="text-muted">{s && s.extra_minutes > 0 && s.debt_minutes <= 0 ? t('slp.stat_extra_sleep') : t('slp.stat_sleep_debt')}</Eyebrow>
          <div className={clsx('font-display text-[34px] font-bold tracking-tighter sm:text-5xl', s && s.debt_minutes > 0 && 'text-danger')}>
            {!s ? '—' : s.debt_minutes > 0 ? fmtMinutes(s.debt_minutes) : s.extra_minutes > 0 ? `+${fmtMinutes(s.extra_minutes)}` : '0m'}
          </div>
        </Tile>
        <Tile className="flex flex-col gap-2 border border-line bg-card">
          <Eyebrow className="text-muted">{t('slp.stat_avg_pickups')}</Eyebrow>
          <div className="font-display text-[34px] font-bold tracking-tighter sm:text-5xl">{s && s.total_records > 0 ? s.avg_phone_pickups.toFixed(1) : '—'}</div>
          {!!s?.nap_count && <div className="text-sm text-muted">{t('slp.stat_naps')}: {s.nap_count}</div>}
        </Tile>
      </section>

      <Tile className="flex flex-col gap-4 border border-line bg-card">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-display text-2xl font-bold">{t('slp.duration_over_time')}</h2>
          <span className="flex items-center gap-2 text-sm text-muted">
            <span className="w-5 border-t-2 border-dashed border-danger" aria-hidden />{t('slp.chart_target', { value: fmtMinutes(target) })}
          </span>
        </div>
        {records.isPending ? (
          <div className="h-56 animate-pulse rounded-2xl bg-bg" />
        ) : nights.length === 0 ? (
          <p className="py-10 text-center text-[15px] text-muted">{t('slp.no_records_range')}</p>
        ) : (
          <DurationChart slots={slots} target={target} latestId={latest?.id} dayFmt={dayFmt} />
        )}
      </Tile>

      <div className="flex flex-wrap gap-4">
        <Tile className="flex flex-[1_1_340px] flex-col gap-4 border border-line bg-card">
          <h2 className="font-display text-xl font-bold">{t('slp.quality_distribution')}</h2>
          {nights.length === 0 ? <p className="text-[15px] text-muted">{t('slp.no_nights')}</p> : <QualityBars nights={nights} />}
        </Tile>
        <Tile className="flex flex-[1_1_340px] flex-col gap-4 border border-line bg-card">
          <h2 className="font-display text-xl font-bold">{t('slp.pickups_title')}</h2>
          {nights.length === 0 ? <p className="text-[15px] text-muted">{t('slp.no_nights')}</p> : <PickupBars slots={slots} dayFmt={dayFmt} />}
        </Tile>
      </div>

      {latest && <SleepSounds record={latest} />}
    </main>
  )
}

type Slot = { day: string; rec?: SleepRecord }

function DurationChart({ slots, target, latestId, dayFmt }: { slots: Slot[]; target: number; latestId?: string; dayFmt: Intl.DateTimeFormat }) {
  const { t } = useTranslation()
  const maxMin = Math.max(...slots.map((s) => (s.rec ? sleepMinutes(s.rec) : 0)))
  const yMax = Math.min(720, Math.max(target * 1.4, maxMin * 1.1, target + 60))
  const ticks = [2, 4, 6, 8, 10, 12].filter((h) => h * 60 < yMax)
  const labelEvery = slots.length <= 7 ? 1 : slots.length <= 30 ? 5 : 15
  return (
    <div className="flex flex-col">
      <div className="flex gap-2">
        <div className="relative h-56 w-7 shrink-0 text-right text-[11px] text-muted" aria-hidden>
          {ticks.map((h) => (
            <span key={h} className="absolute right-0 translate-y-1/2" style={{ bottom: `${((h * 60) / yMax) * 100}%` }}>{h}h</span>
          ))}
        </div>
        <div className="relative h-56 min-w-0 flex-1 border-b border-line">
          {ticks.map((h) => (
            <div key={h} className="absolute inset-x-0 border-t border-line/60" style={{ bottom: `${((h * 60) / yMax) * 100}%` }} aria-hidden />
          ))}
          <div className="absolute inset-x-0 border-t-2 border-dashed border-danger" style={{ bottom: `${(target / yMax) * 100}%` }} aria-hidden />
          <div className={clsx('relative flex h-full items-end', slots.length > 30 ? 'gap-px' : 'gap-1')}>
            {slots.map(({ day, rec }) => {
              const min = rec ? sleepMinutes(rec) : 0
              const date = dayFmt.format(new Date(`${day}T12:00`))
              const label = rec
                ? `${date} · ${t('slp.chart_bar_tooltip', { duration: fmtMinutes(min), quality: rec.quality_rating })} · ${hhmm(rec.actual_bedtime)}→${hhmm(rec.actual_wake_time)}`
                : date
              return (
                <div key={day} tabIndex={rec ? 0 : -1} role={rec ? 'img' : undefined} aria-label={rec ? label : undefined} className="group relative flex h-full flex-1 items-end outline-none">
                  {rec && (
                    <>
                      <div
                        className={clsx('w-full rounded-t-[4px] transition-opacity group-hover:opacity-80 group-focus-visible:opacity-80', rec.id === latestId ? 'bg-accent' : 'bg-brand')}
                        style={{ height: `${(min / yMax) * 100}%` }}
                      />
                      <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-lg bg-nav-on px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap text-on-nav-on group-hover:block group-focus-visible:block">
                        {label}
                      </span>
                    </>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>
      <div className="flex pt-1.5 pl-9 text-[11px] text-muted" aria-hidden>
        {slots.map(({ day }, i) => (
          <span key={day} className="flex-1 text-center whitespace-nowrap">
            {i % labelEvery === 0
              ? slots.length <= 7
                ? new Intl.DateTimeFormat(dayFmt.resolvedOptions().locale, { weekday: 'short' }).format(new Date(`${day}T12:00`))
                : Number(day.slice(8))
              : ''}
          </span>
        ))}
      </div>
    </div>
  )
}

function QualityBars({ nights }: { nights: SleepRecord[] }) {
  const counts = [5, 4, 3, 2, 1].map((q) => ({ q, n: nights.filter((r) => Math.min(5, Math.max(1, r.quality_rating)) === q).length }))
  const max = Math.max(1, ...counts.map((c) => c.n))
  return (
    <ul className="flex flex-col gap-2.5">
      {counts.map(({ q, n }) => (
        <li key={q} className="flex items-center gap-3 text-sm">
          <span className="w-16 shrink-0 font-semibold tracking-wider text-brand" aria-label={`${q}/5`}>{'★'.repeat(q)}</span>
          <div className="h-2.5 flex-1 rounded-full bg-bg" aria-hidden>
            <div className="h-full rounded-full bg-brand" style={{ width: `${(n / max) * 100}%`, minWidth: n ? 6 : 0 }} />
          </div>
          <span className="w-6 text-right text-muted tabular-nums">{n}</span>
        </li>
      ))}
    </ul>
  )
}

function PickupBars({ slots, dayFmt }: { slots: Slot[]; dayFmt: Intl.DateTimeFormat }) {
  const { t } = useTranslation()
  const vals = slots.map((s) => s.rec?.phone_pickups ?? null)
  const recorded = vals.filter((v): v is number => v !== null)
  const max = Math.max(1, ...recorded)
  const avg = recorded.length ? recorded.reduce((a, b) => a + b, 0) / recorded.length : 0
  return (
    <div className="flex flex-col gap-3">
      <div className={clsx('flex h-32 items-end border-b border-line', slots.length > 30 ? 'gap-px' : 'gap-1')}>
        {slots.map(({ day, rec }) => {
          const v = rec?.phone_pickups ?? 0
          const label = `${dayFmt.format(new Date(`${day}T12:00`))}: ${t('ov.pickups', { count: v })}`
          return (
            <div key={day} tabIndex={rec ? 0 : -1} role={rec ? 'img' : undefined} aria-label={rec ? label : undefined} className="group relative flex h-full flex-1 items-end outline-none">
              {rec && (
                <>
                  <div className="w-full rounded-t-[4px] bg-brand group-hover:opacity-80" style={{ height: v ? `${Math.max(4, (v / max) * 100)}%` : '2px' }} />
                  <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-lg bg-nav-on px-2 py-1 text-xs font-semibold whitespace-nowrap text-on-nav-on group-hover:block group-focus-visible:block">{label}</span>
                </>
              )}
            </div>
          )
        })}
      </div>
      <p className="text-sm text-muted">{t('slp.pickups_summary', { avg: avg.toFixed(1), max: recorded.length ? Math.max(...recorded) : 0 })}</p>
    </div>
  )
}
