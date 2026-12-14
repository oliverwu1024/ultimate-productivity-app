import { useTranslation } from 'react-i18next'
import clsx from 'clsx'

export const RANGES = [
  { key: 'common.range_week', days: 7, stats: 'week' },
  { key: 'common.range_month', days: 30, stats: 'month' },
  { key: 'common.range_90d', days: 90, stats: 'month' },
] as const
export type Range = (typeof RANGES)[number]

/** Week / Month / 90d pill group used by the analytics pages. */
export function RangeToggle({ value, onChange }: { value: number; onChange: (i: number) => void }) {
  const { t } = useTranslation()
  return (
    <div role="group" className="flex gap-1 rounded-full border border-line bg-card p-1.5">
      {RANGES.map((r, i) => (
        <button
          key={r.key}
          type="button"
          aria-pressed={i === value}
          onClick={() => onChange(i)}
          className={clsx('min-h-9.5 rounded-full px-4 text-sm font-semibold', i === value ? 'bg-nav-on text-on-nav-on' : 'text-muted hover:text-text')}
        >
          {t(r.key)}
        </button>
      ))}
    </div>
  )
}
