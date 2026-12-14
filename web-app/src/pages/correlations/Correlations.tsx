import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import clsx from 'clsx'
import { Tile } from '@/components/Tile'
import { addDays, isoDate } from '@/lib/dates'
import { sleepMinutes } from '@/lib/sleep'
import { interpretR, linearFit, pearson, type Pair } from '@/lib/stats'
import { useSessions, useSleep } from '@/lib/queries'
import type { ProductivitySession, SleepRecord } from '@/lib/types'

const RANGES = [
  { key: 'common.range_month', days: 30 },
  { key: 'common.range_90d', days: 90 },
  { key: 'common.range_year', days: 365 },
] as const

const PANELS = [
  { title: 'cor.title_duration', x: 'cor.x_duration', value: (r: SleepRecord) => sleepMinutes(r) / 60, fmt: (v: number) => `${v.toFixed(1)}h` },
  { title: 'cor.title_pickups', x: 'cor.x_pickups', value: (r: SleepRecord) => r.phone_pickups, fmt: (v: number) => String(Math.round(v)) },
  { title: 'cor.title_quality', x: 'cor.x_quality', value: (r: SleepRecord) => r.quality_rating, fmt: (v: number) => String(Math.round(v)) },
] as const

/** Completed focus minutes per local day. */
function focusByDay(sessions: ProductivitySession[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const s of sessions) {
    if (!s.completed) continue
    const d = isoDate(new Date(s.started_at))
    m.set(d, (m.get(d) ?? 0) + s.duration_minutes)
  }
  return m
}

/** Night (keyed by wake date) → focus that day. Zero-focus days are left
 *  out: they pile up at y = 0 and fake negative correlations. Naps excluded. */
function pairs(sleep: SleepRecord[], focus: Map<string, number>, value: (r: SleepRecord) => number): Pair[] {
  const out: Pair[] = []
  for (const r of sleep) {
    if (r.is_nap) continue
    const f = focus.get(isoDate(new Date(r.actual_wake_time))) ?? 0
    if (f > 0) out.push([value(r), f])
  }
  return out
}

export function Correlations() {
  const { t } = useTranslation()
  const today = useMemo(() => new Date(new Date().setHours(0, 0, 0, 0)), [])
  const [rangeIdx, setRangeIdx] = useState(1)
  const start = addDays(today, -(RANGES[rangeIdx].days - 1))
  const sleep = useSleep(start, today)
  const sessions = useSessions(start, today)
  const loading = sleep.isPending || sessions.isPending
  const error = sleep.error ?? sessions.error

  const focus = focusByDay(sessions.data ?? [])
  const panels = PANELS.map((p) => {
    const ps = pairs(sleep.data ?? [], focus, p.value)
    return { ...p, pairs: ps, r: pearson(ps), fit: linearFit(ps) }
  })
  const enough = (sleep.data?.length ?? 0) > 0 && (sessions.data?.length ?? 0) > 0

  return (
    <main className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3 pt-2">
        <div>
          <h1 className="font-display text-4xl leading-[1.05] font-bold tracking-tighter text-brand sm:text-[52px]">{t('nav.correlations')}</h1>
          <p className="mt-2 text-[15px] text-muted">{t('cor.subtitle')}</p>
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

      {error && <p role="alert" className="rounded-3xl bg-tint-2 px-5 py-4 text-[15px] text-danger">{error.message}</p>}

      {loading ? (
        <div className="h-80 animate-pulse rounded-tile bg-card" />
      ) : !enough ? (
        <Tile className="border border-line bg-card"><p className="py-8 text-center text-[15px] text-muted">{t('cor.need_records')}</p></Tile>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {panels.map((p, i) => (
            <Tile key={p.title} className={clsx('flex flex-col gap-3', i === 0 ? 'bg-hero text-[#FFF4E6] lg:col-span-2' : 'border border-line bg-card')}>
              <h2 className="font-display text-xl font-bold">{t(p.title)}</h2>
              <p className={clsx('text-[15px] font-medium', i === 0 ? 'text-[#E6E0FF]' : 'text-muted')}>
                {p.r === null ? t('cor.need_pairs', { count: p.pairs.length }) : interpretR(p.r, p.pairs.length, t)}
              </p>
              <Scatter pairs={p.pairs} fit={p.fit} xLabel={t(p.x)} yLabel={t('cor.y_focus')} fmtX={p.fmt} inverse={i === 0} tall={i === 0} />
            </Tile>
          ))}
        </div>
      )}
    </main>
  )
}

function Scatter({
  pairs, fit, xLabel, yLabel, fmtX, inverse, tall,
}: {
  pairs: Pair[]
  fit: { slope: number; intercept: number } | null
  xLabel: string
  yLabel: string
  fmtX: (v: number) => string
  inverse?: boolean
  tall?: boolean
}) {
  const { t } = useTranslation()
  if (pairs.length === 0) return <p className="py-6 text-[15px] opacity-70">{t('cor.not_enough')}</p>

  const W = tall ? 1000 : 520
  const H = tall ? 300 : 260
  const pad = { l: 48, r: 16, t: 12, b: 40 }
  const pw = W - pad.l - pad.r
  const ph = H - pad.t - pad.b
  const xs = pairs.map(([x]) => x)
  let lo = Math.min(...xs)
  let hi = Math.max(...xs)
  if (hi - lo < 1e-9) { lo -= 1; hi += 1 }
  const span = hi - lo
  lo -= span * 0.08
  hi += span * 0.08
  const yMax = Math.max(60, ...pairs.map(([, y]) => y)) * 1.1
  const X = (v: number) => pad.l + ((v - lo) / (hi - lo)) * pw
  const Y = (v: number) => pad.t + ph - (v / yMax) * ph
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round((yMax * f) / 10) * 10)
  // Whole-number data (pickups, quality) gets integer ticks and a small
  // deterministic sideways jitter so stacked dots stay visible.
  const discrete = xs.every((x) => Number.isInteger(x))
  const xTicks = discrete
    ? Array.from({ length: Math.floor(hi) - Math.ceil(lo) + 1 }, (_, i) => Math.ceil(lo) + i)
    : [0, 0.25, 0.5, 0.75, 1].map((f) => lo + (hi - lo) * f)
  const jitter = (i: number) => (discrete ? (((i * 37) % 11) - 5) * (pw / (hi - lo)) * 0.025 : 0)
  const ink = inverse ? 'fill-hero-muted' : 'fill-muted'
  const grid = inverse ? 'stroke-[#FFF4E6]/12' : 'stroke-line'

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`${xLabel} vs ${yLabel}, ${pairs.length} days`}>
      {yTicks.map((v) => (
        <g key={v}>
          <line x1={pad.l} x2={W - pad.r} y1={Y(v)} y2={Y(v)} className={grid} strokeWidth={1} />
          <text x={pad.l - 8} y={Y(v) + 4} textAnchor="end" className={clsx(ink, 'text-[11px]')}>{v}</text>
        </g>
      ))}
      {xTicks.map((v, i) => (
        <text key={i} x={X(v)} y={H - pad.b + 18} textAnchor="middle" className={clsx(ink, 'text-[11px]')}>{fmtX(v)}</text>
      ))}
      <text x={pad.l + pw / 2} y={H - 4} textAnchor="middle" className={clsx(ink, 'text-[12px] font-semibold')}>{xLabel}</text>
      <text x={12} y={pad.t + ph / 2} textAnchor="middle" transform={`rotate(-90 12 ${pad.t + ph / 2})`} className={clsx(ink, 'text-[12px] font-semibold')}>{yLabel}</text>
      {fit && (
        <line
          x1={X(lo)} y1={Y(Math.max(0, fit.slope * lo + fit.intercept))}
          x2={X(hi)} y2={Y(Math.max(0, fit.slope * hi + fit.intercept))}
          strokeWidth={2.5} strokeDasharray="6 5" strokeLinecap="round"
          className={inverse ? 'stroke-accent' : 'stroke-danger'}
        />
      )}
      {pairs.map(([x, y], i) => (
        <circle key={i} cx={X(x) + jitter(i)} cy={Y(y)} r={6} strokeWidth={2} className={inverse ? 'fill-[#E6E0FF] stroke-hero' : 'fill-brand stroke-card'}>
          <title>{`${fmtX(x)} → ${Math.round(y)} min`}</title>
        </circle>
      ))}
    </svg>
  )
}
