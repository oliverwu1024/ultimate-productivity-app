import { useTranslation } from 'react-i18next'
import type { ReactNode } from 'react'
import { Tile } from '@/components/Tile'
import { CATEGORIES, CATEGORY_COLOR, PRIORITIES, fmtDuration } from '@/lib/calendar'
import type { CalendarEvent } from '@/lib/types'

/** Month analytics: four single-measure charts, so one brand hue each, no
 *  legend; values are direct labels or hover tooltips. */
export function CalendarAnalytics({ events, month }: { events: CalendarEvent[]; month: Date }) {
  const { t, i18n } = useTranslation()
  const title = `${t('cal.analytics')} — ${new Intl.DateTimeFormat(i18n.language, { month: 'long', year: 'numeric' }).format(month)}`
  const inMonth = events.filter((e) => {
    const s = new Date(e.start_time)
    return s.getFullYear() === month.getFullYear() && s.getMonth() === month.getMonth()
  })

  const minutes = (e: CalendarEvent) => Math.max(0, (new Date(e.end_time).getTime() - new Date(e.start_time).getTime()) / 60_000)
  const byCategory = CATEGORIES.map((c) => ({ c, min: inMonth.filter((e) => e.category === c).reduce((s, e) => s + minutes(e), 0) }))
    .filter((x) => x.min > 0)
    .sort((a, b) => b.min - a.min)
  const totalMin = byCategory.reduce((s, x) => s + x.min, 0)

  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const perDay = Array.from({ length: daysInMonth }, (_, i) => inMonth.filter((e) => new Date(e.start_time).getDate() === i + 1).length)
  const byPriority = PRIORITIES.map((p) => ({ p, n: inMonth.filter((e) => e.priority === p).length }))
  const byWeekday = Array.from({ length: 7 }, (_, i) => inMonth.filter((e) => (new Date(e.start_time).getDay() + 6) % 7 === i).length)
  const weekdayLabel = (i: number) => new Intl.DateTimeFormat(i18n.language, { weekday: 'short' }).format(new Date(2024, 0, 1 + i))

  const empty = <p className="py-6 text-[15px] text-muted">{t('cal.no_events_month')}</p>

  return (
    <section className="flex flex-col gap-4">
      <h2 className="font-display text-2xl font-bold">{title}</h2>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <ChartTile title={t('cal.chart_time_by_category')} aside={totalMin > 0 ? fmtDuration(totalMin) : undefined}>
          {inMonth.length === 0 ? empty : totalMin === 0 ? <p className="py-6 text-[15px] text-muted">{t('cal.all_zero_duration')}</p> : (
            <ul className="flex flex-col gap-3">
              {byCategory.map(({ c, min }) => (
                <li key={c} className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="flex items-center gap-2 font-semibold">
                      <span className="size-2.5 rounded-full" style={{ background: CATEGORY_COLOR[c] }} aria-hidden />
                      {t(`common.category_${c}`)}
                    </span>
                    <span className="text-muted tabular-nums">{fmtDuration(min)} · {Math.round((min / totalMin) * 100)}%</span>
                  </div>
                  <HBar value={min} max={byCategory[0].min} />
                </li>
              ))}
            </ul>
          )}
        </ChartTile>

        <ChartTile title={t('cal.chart_events_per_day')}>
          {inMonth.length === 0 ? empty : (
            <VBars
              values={perDay}
              label={(i) => String(i + 1)}
              tip={(i, v) => t('cal.per_day', { day: i + 1, count: v })}
              tick={(i) => i === 0 || (i + 1) % 7 === 1 || i === daysInMonth - 1}
            />
          )}
        </ChartTile>

        <ChartTile title={t('cal.chart_priority_distribution')}>
          {inMonth.length === 0 ? empty : (
            <ul className="flex flex-col gap-3">
              {byPriority.map(({ p, n }) => (
                <li key={p} className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-semibold">{t(`common.priority_${p}`)}</span>
                    <span className="text-muted tabular-nums">{t('cal.events', { count: n })}</span>
                  </div>
                  <HBar value={n} max={Math.max(1, ...byPriority.map((x) => x.n))} />
                </li>
              ))}
            </ul>
          )}
        </ChartTile>

        <ChartTile title={t('cal.chart_by_day_of_week')}>
          {inMonth.length === 0 ? empty : (
            <VBars values={byWeekday} label={weekdayLabel} tip={(i, v) => `${weekdayLabel(i)}: ${t('cal.events', { count: v })}`} tick={() => true} />
          )}
        </ChartTile>
      </div>
    </section>
  )
}

function ChartTile({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
  return (
    <Tile className="flex flex-col gap-4 border border-line bg-card">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-display text-lg font-bold">{title}</h3>
        {aside && <span className="font-display text-lg font-bold text-brand">{aside}</span>}
      </div>
      {children}
    </Tile>
  )
}

function HBar({ value, max }: { value: number; max: number }) {
  return (
    <div className="h-2.5 rounded-full bg-bg" aria-hidden>
      <div className="h-full rounded-full bg-brand" style={{ width: `${max ? (value / max) * 100 : 0}%`, minWidth: value > 0 ? 6 : 0 }} />
    </div>
  )
}

/** Vertical bars with a hover / focus tooltip per bar. */
function VBars({
  values, label, tip, tick,
}: { values: number[]; label: (i: number) => string; tip: (i: number, v: number) => string; tick: (i: number) => boolean }) {
  const max = Math.max(1, ...values)
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex h-36 items-end gap-0.5 border-b border-line">
        {values.map((v, i) => (
          <div key={i} tabIndex={0} role="img" aria-label={tip(i, v)} className="group relative flex h-full flex-1 items-end outline-none">
            <div
              className="w-full rounded-t-[4px] bg-brand transition-opacity group-hover:opacity-80 group-focus-visible:opacity-80"
              style={{ height: v ? `${Math.max(4, (v / max) * 100)}%` : '0' }}
            />
            <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-lg bg-nav-on px-2 py-1 text-xs font-semibold whitespace-nowrap text-on-nav-on group-hover:block group-focus-visible:block">
              {tip(i, v)}
            </span>
          </div>
        ))}
      </div>
      <div className="flex gap-0.5 text-[11px] text-muted" aria-hidden>
        {values.map((_, i) => <span key={i} className="flex-1 text-center">{tick(i) ? label(i) : ''}</span>)}
      </div>
    </div>
  )
}
