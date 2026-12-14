import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import clsx from 'clsx'
import { Printer } from 'lucide-react'
import { buttonClass } from '@/components/styles'
import { addDays, fmtMinutes } from '@/lib/dates'
import { sleepDay, sleepMinutes } from '@/lib/sleep'
import { CATEGORY_COLOR } from '@/lib/calendar'
import { useCalendar, useSessions, useSleep } from '@/lib/queries'
import type { CalendarEvent, ProductivitySession, SleepRecord } from '@/lib/types'
import { useNow, useToday } from '@/lib/clock'

const PERIODS = ['rep.period_this_week', 'rep.period_last_week', 'rep.period_this_month', 'rep.period_last_month'] as const

function periodRange(i: number, today: Date): [Date, Date] {
  const monday = addDays(today, -((today.getDay() + 6) % 7))
  const y = today.getFullYear(), m = today.getMonth()
  switch (i) {
    case 0: return [monday, addDays(monday, 6)]
    case 1: return [addDays(monday, -7), addDays(monday, -1)]
    case 2: return [new Date(y, m, 1), new Date(y, m + 1, 0)]
    default: return [new Date(y, m - 1, 1), new Date(y, m, 0)]
  }
}

export function Reports() {
  const { t, i18n } = useTranslation()
  const today = useToday()
  const now = useNow()
  const [period, setPeriod] = useState(0)
  const [start, end] = periodRange(period, today)
  const sleep = useSleep(start, end)
  const sessions = useSessions(start, end)
  const events = useCalendar(start, end)
  const loading = sleep.isPending || sessions.isPending || events.isPending
  const error = sleep.error ?? sessions.error ?? events.error
  const dateFmt = new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'short', year: 'numeric' })

  return (
    <main className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3 pt-2 print:hidden">
        <h1 className="font-display text-4xl leading-[1.05] font-bold tracking-tighter text-brand sm:text-[52px]">{t('nav.reports')}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" className="flex flex-wrap gap-1 rounded-full border border-line bg-card p-1.5">
            {PERIODS.map((key, i) => (
              <button
                key={key}
                type="button"
                aria-pressed={i === period}
                onClick={() => setPeriod(i)}
                className={clsx('min-h-9.5 rounded-full px-4 text-sm font-semibold', i === period ? 'bg-nav-on text-on-nav-on' : 'text-muted hover:text-text')}
              >
                {t(key)}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => window.print()} className={buttonClass.outline}>
            <Printer size={17} aria-hidden />{t('rep.print')}
          </button>
        </div>
      </div>

      {error && <p role="alert" className="rounded-3xl bg-tint-2 px-5 py-4 text-[15px] text-danger">{error.message}</p>}

      <article className="flex flex-col gap-6 rounded-tile border border-line bg-card p-6 sm:p-9 print:rounded-none print:border-0 print:p-0">
        <header className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-5">
          <div>
            <div className="font-display text-sm font-bold text-brand">ultiq<span className="text-danger">.</span></div>
            <h2 className="mt-1 font-display text-3xl font-bold tracking-tight">{t('rep.report_title')}</h2>
            <p className="mt-1 text-[15px] text-muted">{t(PERIODS[period])} · {dateFmt.format(start)} – {dateFmt.format(end)}</p>
          </div>
        </header>
        {loading ? (
          <div className="h-64 animate-pulse rounded-2xl bg-bg" />
        ) : (
          <>
            <SleepSection records={sleep.data ?? []} dateFmt={dateFmt} />
            <FocusSection records={sessions.data ?? []} />
            <CalendarSection records={events.data ?? []} />
          </>
        )}
        <footer className="border-t border-line pt-4 text-xs text-muted">{t('rep.generated', { date: dateFmt.format(now) })}</footer>
      </article>
    </main>
  )
}

function Section({ title, color, children }: { title: string; color: string; children: ReactNode }) {
  return (
    <section className="flex break-inside-avoid flex-col gap-3">
      <h3 className="flex items-center gap-2.5 font-display text-xl font-bold">
        <span className={clsx('size-3 rounded-full', color)} aria-hidden />{title}
      </h3>
      {children}
    </section>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-bg px-4 py-3 print:border print:border-line">
      <div className="text-xs font-semibold tracking-wide text-muted uppercase">{label}</div>
      <div className="mt-1 font-display text-2xl font-bold tracking-tight">{value}</div>
    </div>
  )
}

function SleepSection({ records, dateFmt }: { records: SleepRecord[]; dateFmt: Intl.DateTimeFormat }) {
  const { t } = useTranslation()
  const nights = records.filter((r) => !r.is_nap)
  const naps = records.length - nights.length
  const avg = nights.length ? nights.reduce((s, r) => s + sleepMinutes(r), 0) / nights.length : 0
  const quality = nights.length ? nights.reduce((s, r) => s + r.quality_rating, 0) / nights.length : 0
  const pickups = nights.reduce((s, r) => s + r.phone_pickups, 0)
  // Best night labelled by its sleep-day (a Tue 02:00 bedtime is Monday's night).
  const best = nights.reduce<SleepRecord | undefined>((b, r) => (!b || r.quality_rating > b.quality_rating ? r : b), undefined)
  return (
    <Section title={t('nav.sleep')} color="bg-hero">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={t('rep.sleep_nights')} value={String(nights.length)} />
        <Stat label={t('slp.stat_avg_duration')} value={fmtMinutes(avg)} />
        <Stat label={t('slp.stat_avg_quality')} value={nights.length ? `${quality.toFixed(1)}/5` : '—'} />
        <Stat label={t('rep.sleep_total_pickups')} value={String(pickups)} />
        {naps > 0 && <Stat label={t('slp.stat_naps')} value={String(naps)} />}
      </div>
      <p className="text-[15px]">
        <strong>{t('rep.best_night')}</strong>{' '}
        {best ? `${dateFmt.format(new Date(`${sleepDay(best.actual_bedtime)}T12:00`))} (${best.quality_rating}★, ${fmtMinutes(sleepMinutes(best))})` : '—'}
      </p>
    </Section>
  )
}

function FocusSection({ records }: { records: ProductivitySession[] }) {
  const { t } = useTranslation()
  const done = records.filter((s) => s.completed)
  const total = done.reduce((s, x) => s + x.duration_minutes, 0)
  const byTag = new Map<string, [number, number]>()
  for (const s of done) {
    const [m, c] = byTag.get(s.tag) ?? [0, 0]
    byTag.set(s.tag, [m + s.duration_minutes, c + 1])
  }
  const top = [...byTag.entries()].sort((a, b) => b[1][0] - a[1][0]).slice(0, 5)
  return (
    <Section title={t('nav.focus')} color="bg-accent">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={t('rep.focus_sessions')} value={String(done.length)} />
        <Stat label={t('rep.focus_total')} value={fmtMinutes(total)} />
        <Stat label={t('rep.focus_avg_session')} value={done.length ? fmtMinutes(total / done.length) : '—'} />
        <Stat label={t('rep.focus_pickups')} value={String(done.reduce((s, x) => s + x.phone_pickups, 0))} />
      </div>
      {top.length > 0 && (
        <div>
          <p className="mb-2 text-sm font-semibold">{t('foc.top_tags')}</p>
          <ul className="flex flex-col gap-2">
            {top.map(([tag, [m, c]]) => (
              <li key={tag} className="flex items-center gap-3 text-sm">
                <span className="w-28 shrink-0 truncate font-semibold">{tag}</span>
                <div className="h-2 flex-1 rounded-full bg-bg print:border print:border-line" aria-hidden>
                  <div className="h-full rounded-full bg-brand" style={{ width: `${(m / top[0][1][0]) * 100}%` }} />
                </div>
                <span className="w-40 shrink-0 text-right text-muted tabular-nums">{fmtMinutes(m)} · {t('common.sessions', { count: c })}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  )
}

function CalendarSection({ records }: { records: CalendarEvent[] }) {
  const { t, i18n } = useTranslation()
  const scheduled = records.reduce((s, e) => s + Math.max(0, (new Date(e.end_time).getTime() - new Date(e.start_time).getTime()) / 60_000), 0)
  const byCat = new Map<CalendarEvent['category'], number>()
  for (const e of records) byCat.set(e.category, (byCat.get(e.category) ?? 0) + 1)
  const cats = [...byCat.entries()].sort((a, b) => b[1] - a[1])
  const byDow = Array.from({ length: 7 }, (_, i) => records.filter((e) => (new Date(e.start_time).getDay() + 6) % 7 === i).length)
  const busiestIdx = byDow.indexOf(Math.max(...byDow))
  const busiest = records.length
    ? t('rep.busiest_value', { day: new Intl.DateTimeFormat(i18n.language, { weekday: 'short' }).format(new Date(2024, 0, 1 + busiestIdx)), count: byDow[busiestIdx] })
    : '—'
  return (
    <Section title={t('nav.calendar')} color="bg-coach">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label={t('rep.cal_events')} value={String(records.length)} />
        <Stat label={t('rep.cal_scheduled')} value={fmtMinutes(scheduled)} />
        <Stat label={t('rep.cal_busiest')} value={busiest} />
      </div>
      {cats.length > 0 && (
        <div>
          <p className="mb-2 text-sm font-semibold">{t('rep.by_category')}</p>
          <ul className="flex flex-wrap gap-2">
            {cats.map(([c, n]) => (
              <li key={c} className="flex items-center gap-2 rounded-full bg-bg px-3.5 py-1.5 text-sm font-semibold print:border print:border-line">
                <span className="size-2.5 rounded-full" style={{ background: CATEGORY_COLOR[c] }} aria-hidden />
                {t(`common.category_${c}`)} · {t('cal.events', { count: n })}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  )
}
