import { useState } from 'react'
import clsx from 'clsx'
import { useTranslation } from 'react-i18next'
import type { AdminDailyActivity } from '@/lib/types'

/** Stack order, bottom → top. Colour = the categorical slot in index.css. */
export const ACTIVITY_KINDS = [
  { key: 'sleep', label: 'admin.kind_sleep', color: 'var(--act-sleep)' },
  { key: 'focus', label: 'admin.kind_focus', color: 'var(--act-focus)' },
  { key: 'checklist', label: 'admin.kind_checklist', color: 'var(--act-checklist)' },
  { key: 'calendar', label: 'admin.kind_calendar', color: 'var(--act-calendar)' },
  { key: 'coach', label: 'admin.kind_coach', color: 'var(--act-coach)' },
  { key: 'alarms', label: 'admin.kind_alarm', color: 'var(--act-alarms)' },
] as const satisfies readonly { key: keyof Omit<AdminDailyActivity, 'date'>; label: string; color: string }[]

const total = (d: AdminDailyActivity) => ACTIVITY_KINDS.reduce((n, k) => n + d[k.key], 0)

/** Short day label ("Dec 3") for a YYYY-MM-DD date, without a timezone shift. */
function dayLabel(date: string, lang: string) {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(lang, { month: 'short', day: 'numeric' })
}

/** 30-day stacked bar of a user's tracked events, with a table view. */
export function ActivityChart({ days }: { days: AdminDailyActivity[] }) {
  const { t, i18n } = useTranslation()
  const [asTable, setAsTable] = useState(false)
  const max = Math.max(1, ...days.map(total))
  const sum = days.reduce((n, d) => n + total(d), 0)
  const lang = i18n.language

  return (
    <section className="flex flex-col gap-3" aria-labelledby="activity-chart-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="activity-chart-title" className="font-display text-base font-bold">
          {t('admin.daily_activity')} <span className="text-sm font-semibold text-muted">· {t('admin.events_total', { count: sum })}</span>
        </h3>
        <button type="button" onClick={() => setAsTable((v) => !v)} className="text-sm font-semibold text-brand underline-offset-2 hover:underline">
          {asTable ? t('admin.show_chart') : t('admin.show_table')}
        </button>
      </div>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {ACTIVITY_KINDS.map((k) => (
          <li key={k.key} className="flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: k.color }} />
            {t(k.label)}
          </li>
        ))}
      </ul>

      {asTable ? (
        <ActivityTable days={days} lang={lang} />
      ) : (
        <div className="flex flex-col gap-1.5">
          <div className="flex h-36 items-end gap-0.5 border-b border-line">
            {days.map((d, i) => {
              const n = total(d)
              const label = `${dayLabel(d.date, lang)}: ${t('admin.events_total', { count: n })}`
              return (
                <div key={d.date} tabIndex={0} role="img" aria-label={label} className="group relative flex h-full flex-1 items-end outline-none">
                  <div
                    className="flex w-full flex-col-reverse overflow-hidden rounded-t-[4px] group-hover:opacity-85 group-focus-visible:opacity-85"
                    style={{ height: n ? `${Math.max(3, (n / max) * 100)}%` : '0' }}
                  >
                    {ACTIVITY_KINDS.filter((k) => d[k.key] > 0).map((k, j) => (
                      <div
                        key={k.key}
                        className={j > 0 ? 'border-b-2 border-bg' : undefined}
                        style={{ flexGrow: d[k.key], flexBasis: 0, background: k.color, minHeight: 2 }}
                      />
                    ))}
                  </div>
                  <div className={clsx(
                    'pointer-events-none absolute bottom-full z-10 mb-1.5 hidden min-w-36 rounded-xl border border-line bg-card px-3 py-2 text-xs shadow-lg group-hover:block group-focus-visible:block',
                    // Keep the tooltip inside the chart at either end.
                    i < 4 ? 'left-0' : i >= days.length - 4 ? 'right-0' : 'left-1/2 -translate-x-1/2',
                  )}>
                    <div className="mb-1 font-semibold">{dayLabel(d.date, lang)}</div>
                    {n === 0 ? <div className="text-muted">{t('admin.no_activity')}</div> : (
                      <dl className="flex flex-col gap-0.5">
                        {ACTIVITY_KINDS.filter((k) => d[k.key] > 0).map((k) => (
                          <div key={k.key} className="flex items-center justify-between gap-3">
                            <dt className="flex items-center gap-1.5 text-muted">
                              <span aria-hidden className="size-2 rounded-[2px]" style={{ background: k.color }} />{t(k.label)}
                            </dt>
                            <dd className="font-semibold tabular-nums">{d[k.key]}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
          <div className="flex justify-between text-[11px] text-muted">
            <span>{days[0] && dayLabel(days[0].date, lang)}</span>
            <span>{days.at(-1) && dayLabel(days.at(-1)!.date, lang)}</span>
          </div>
        </div>
      )}
    </section>
  )
}

function ActivityTable({ days, lang }: { days: AdminDailyActivity[]; lang: string }) {
  const { t } = useTranslation()
  const active = days.filter((d) => total(d) > 0).reverse()
  if (active.length === 0) return <p className="text-sm text-muted">{t('admin.no_activity_30d')}</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs font-semibold text-muted uppercase">
          <tr>
            <th className="py-1.5 pr-3">{t('admin.day')}</th>
            {ACTIVITY_KINDS.map((k) => <th key={k.key} className="px-2 py-1.5 text-right">{t(k.label)}</th>)}
          </tr>
        </thead>
        <tbody>
          {active.map((d) => (
            <tr key={d.date} className="border-t border-line">
              <td className="py-1.5 pr-3 whitespace-nowrap">{dayLabel(d.date, lang)}</td>
              {ACTIVITY_KINDS.map((k) => <td key={k.key} className="px-2 py-1.5 text-right tabular-nums">{d[k.key] || '–'}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
