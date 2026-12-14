import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { RotateCw, Sparkles, X } from 'lucide-react'
import clsx from 'clsx'
import { Eyebrow, Tile } from '@/components/Tile'
import { ApiError } from '@/lib/api'
import { addDays, fmtMinutes, greetingKey, hhmm, isoDate } from '@/lib/dates'
import { isDoneOn, showsOn } from '@/lib/checklist'
import { sleepDay, sleepMinutes } from '@/lib/sleep'
import {
  keys, useCalendar, useChecklist, useSessionStats, useSessions, useSleep, useToggleChecklist, useWeeklyInsight,
} from '@/lib/queries'
import type { CalendarEvent, SleepRecord } from '@/lib/types'
import { useNow } from '@/lib/clock'

const ONBOARDING_KEY = 'ultiq_onboarding_dismissed'

function Skeleton({ className }: { className?: string }) {
  return <div className={clsx('animate-pulse rounded-xl bg-current opacity-10', className)} />
}


export function Overview() {
  const { t, i18n } = useTranslation()
  const qc = useQueryClient()
  const nowMs = useNow()
  const now = useMemo(() => new Date(nowMs), [nowMs])
  const [guideHidden, setGuideHidden] = useState(() => localStorage.getItem(ONBOARDING_KEY) != null)

  const weekday = new Intl.DateTimeFormat(i18n.language, { weekday: 'long' }).format(now)
  const longDate = new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' }).format(now)

  const refresh = () => {
    for (const root of ['calendar', 'checklist', 'sleep', 'sessions', 'sessionStats']) {
      void qc.invalidateQueries({ queryKey: [root] })
    }
  }

  return (
    <main className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3 pt-2">
        <div>
          <h1 className="font-display text-4xl leading-[1.05] font-bold tracking-tighter text-brand sm:text-[52px]">
            {weekday}.<br />{t(greetingKey(now))}.
          </h1>
          <p className="mt-2 text-[15px] text-muted">{longDate}</p>
        </div>
        <button
          type="button"
          onClick={refresh}
          className="h-11.5 rounded-full border-2 border-brand px-5.5 text-[15px] font-semibold text-brand"
        >
          {t('common.refresh')}
        </button>
      </div>

      {!guideHidden && (
        <div className="flex items-start gap-3 rounded-3xl bg-tint-3 px-5 py-4 text-[15px]">
          <div className="flex-1 leading-relaxed">
            <p className="font-semibold">{t('ov.guide_title')}</p>
            <p className="mt-1 text-muted">
              <strong className="text-text">{t('nav.calendar')}</strong> = {t('ov.guide_calendar_desc')}{' '}
              <strong className="text-text">{t('nav.checklist')}</strong> = {t('ov.guide_checklist_desc')}
            </p>
          </div>
          <button
            type="button"
            aria-label={t('common.dismiss')}
            onClick={() => {
              localStorage.setItem(ONBOARDING_KEY, '1')
              setGuideHidden(true)
            }}
            className="-m-2 flex size-11 items-center justify-center rounded-full text-muted hover:text-text"
          >
            <X size={18} aria-hidden />
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-4">
        <LastNightTile now={now} />
        <FocusTile now={now} />
      </div>
      <div className="flex flex-wrap gap-4">
        <ChecklistTile now={now} />
        <EventsTile now={now} />
        <CoachTile />
      </div>
    </main>
  )
}

function ScoreRing({ quality, label }: { quality: number; label: string }) {
  const r = 78
  const c = 2 * Math.PI * r
  return (
    <svg width="190" height="190" viewBox="0 0 190 190" role="img" aria-label={`${label} ${quality}/5`} className="shrink-0">
      <circle cx="95" cy="95" r={r} fill="none" strokeWidth="18" className="stroke-hero-track" />
      <circle
        cx="95" cy="95" r={r} fill="none" strokeWidth="18" strokeLinecap="round"
        strokeDasharray={`${(Math.min(5, Math.max(0, quality)) / 5) * c} ${c}`} transform="rotate(-90 95 95)"
        className="stroke-accent"
      />
      <text x="95" y="104" textAnchor="middle" className="fill-[#FFF4E6] font-display text-5xl font-bold">
        {quality}<tspan className="fill-hero-muted text-2xl">/5</tspan>
      </text>
      <text x="95" y="130" textAnchor="middle" className="fill-hero-muted text-[13px]">{label}</text>
    </svg>
  )
}

function LastNightTile({ now }: { now: Date }) {
  const { t } = useTranslation()
  const { data, isPending } = useSleep(addDays(now, -7), now)

  const nights = (data ?? []).filter((r) => !r.is_nap)
  const latest = nights.reduce<SleepRecord | undefined>(
    (best, r) => (!best || r.actual_wake_time > best.actual_wake_time ? r : best), undefined,
  )
  // Minutes slept on each of the last 7 nights (by sleep-day, so the last
  // bar is last night), same bucketing as the Sleep page and Android.
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = isoDate(addDays(now, i - 7))
    return nights.filter((r) => sleepDay(r.actual_bedtime) === day).reduce((s, r) => s + sleepMinutes(r), 0)
  })
  const maxBar = Math.max(9 * 60, ...week)

  return (
    <Tile label={t('ov.last_night')} className="flex min-h-75 flex-[2_1_520px] flex-wrap items-center gap-7 bg-hero text-[#FFF4E6]">
      {isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : !latest ? (
        <div className="flex flex-col gap-3">
          <Eyebrow className="text-hero-muted">{t('ov.last_night')}</Eyebrow>
          <p className="max-w-md text-lg">{t('ov.no_sleep')}</p>
        </div>
      ) : (
        <>
          <ScoreRing quality={latest.quality_rating} label={t('ov.quality')} />
          <div className="flex flex-[1_1_220px] flex-col gap-3.5">
            <div className="flex items-baseline justify-between gap-3">
              <Eyebrow className="text-hero-muted">{t('ov.last_night')}</Eyebrow>
              <Link to="/sleep" className="text-sm font-semibold text-hero-muted hover:text-[#FFF4E6]">
                {t('ov.sleep_analytics')} →
              </Link>
            </div>
            <div className="font-display text-[56px] leading-none font-bold tracking-tighter">{fmtMinutes(sleepMinutes(latest))}</div>
            <div className="text-[15px] text-[#E6E0FF]">
              {hhmm(latest.actual_bedtime)} → {hhmm(latest.actual_wake_time)} · {t('ov.pickups', { count: latest.phone_pickups })}
            </div>
            <div className="flex h-12 items-end gap-1.5" aria-hidden>
              {week.map((m, i) => (
                <div
                  key={i}
                  title={fmtMinutes(m)}
                  className={clsx('w-5.5 rounded-md', i === 6 ? 'bg-accent' : 'bg-hero-bar')}
                  style={{ height: `${Math.max(4, Math.round((m / maxBar) * 48))}px` }}
                />
              ))}
            </div>
          </div>
        </>
      )}
    </Tile>
  )
}

function FocusTile({ now }: { now: Date }) {
  const { t } = useTranslation()
  const sessions = useSessions(now, now)
  const stats = useSessionStats('week')

  const done = (sessions.data ?? []).filter((s) => s.completed)
  const minutes = done.reduce((s, x) => s + x.duration_minutes, 0)
  const pickups = (sessions.data ?? []).reduce((s, x) => s + x.phone_pickups, 0)
  const streak = stats.data?.current_streak_days ?? 0

  return (
    <Tile label={t('ov.today_focus')} className="flex min-h-75 flex-[1_1_280px] flex-col gap-2.5 bg-accent text-on-accent">
      <Eyebrow>{t('ov.today_focus')}</Eyebrow>
      {sessions.isPending ? (
        <Skeleton className="h-16 w-48" />
      ) : done.length === 0 ? (
        <p className="text-lg font-medium">{t('ov.no_focus')}</p>
      ) : (
        <>
          <div className="font-display text-[64px] leading-none font-bold tracking-tighter">{fmtMinutes(minutes)}</div>
          <div className="text-[15px]">
            {t('common.sessions', { count: done.length })}
            {pickups > 0 && <> · {t('ov.pickups', { count: pickups })}</>}
          </div>
        </>
      )}
      {streak > 0 && <div className="text-[15px] font-semibold">{t('ov.day_streak', { count: streak })}</div>}
      <div className="grow" />
      <Link to="/focus" className="flex min-h-11.5 items-center self-start rounded-full bg-[#1A1238] px-5 text-[15px] font-semibold text-[#FFF4E6]">
        {t('ov.focus_analytics')} →
      </Link>
    </Tile>
  )
}

function ChecklistTile({ now }: { now: Date }) {
  const { t } = useTranslation()
  // 60 days back so recurring items (due_date = their start date) are included.
  const start = addDays(now, -60)
  const { data, isPending } = useChecklist(start, now)
  const toggle = useToggleChecklist(keys.checklist(isoDate(start), isoDate(now)), now)

  const visible = (data ?? []).filter((i) => showsOn(i, now))
  const doneCount = visible.filter((i) => isDoneOn(i, now)).length
  const open = visible.filter((i) => !isDoneOn(i, now)).sort((a, b) => b.priority - a.priority)
  const closed = visible.filter((i) => isDoneOn(i, now))
  const shown = [...open, ...closed].slice(0, 5)
  const moreOpen = open.length - shown.filter((i) => !isDoneOn(i, now)).length

  return (
    <Tile className="flex flex-[1_1_300px] flex-col gap-1 border border-line bg-card">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h2 className="font-display text-[22px] font-bold">
          <Link to="/checklist" className="hover:underline">{t('ov.today_checklist')}</Link>
        </h2>
        {visible.length > 0 && (
          <span className="font-display text-[22px] font-bold text-danger" aria-label={t('common.progress_done', { done: doneCount, total: visible.length })}>
            {doneCount}/{visible.length}
          </span>
        )}
      </div>
      {isPending ? (
        <div className="flex flex-col gap-3"><Skeleton className="h-6" /><Skeleton className="h-6" /><Skeleton className="h-6" /></div>
      ) : visible.length === 0 ? (
        <p className="text-[15px] text-muted">{t('ov.no_items')}</p>
      ) : (
        <>
          {shown.map((item) => {
            const done = isDoneOn(item, now)
            return (
              <label key={item.id} className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px]">
                <input
                  type="checkbox"
                  checked={done}
                  onChange={() => toggle.mutate(item)}
                  className="size-5 shrink-0 accent-brand"
                />
                <span className={done ? 'text-done line-through' : undefined}>{item.title}</span>
              </label>
            )
          })}
          {moreOpen > 0 && (
            <Link to="/checklist" className="pt-1 text-sm font-semibold text-muted hover:text-text">
              {t('ov.more_open', { count: moreOpen })}
            </Link>
          )}
        </>
      )}
    </Tile>
  )
}

const CATEGORY_TINT: Record<CalendarEvent['category'], string> = {
  study: 'bg-tint-3',
  project: 'bg-tint-1',
  exercise: 'bg-tint-1',
  personal: 'bg-tint-2',
  other: 'bg-tint-1',
}

function EventsTile({ now }: { now: Date }) {
  const { t } = useTranslation()
  const { data, isPending } = useCalendar(now, now)
  const today = isoDate(now)
  const events = (data ?? [])
    .filter((e) => isoDate(new Date(e.start_time)) === today)
    .sort((a, b) => a.start_time.localeCompare(b.start_time))
    .slice(0, 5)

  return (
    <Tile className="flex flex-[1_1_300px] flex-col gap-3 border border-line bg-card">
      <h2 className="mb-1 font-display text-[22px] font-bold">
        <Link to="/calendar" className="hover:underline">{t('ov.today_events')}</Link>
      </h2>
      {isPending ? (
        <div className="flex flex-col gap-3"><Skeleton className="h-11" /><Skeleton className="h-11" /></div>
      ) : events.length === 0 ? (
        <p className="text-[15px] text-muted">{t('ov.no_events')}</p>
      ) : (
        events.map((e) => (
          <div key={e.id} className="flex items-center gap-3.5">
            <div className="w-14.5 shrink-0 font-display text-lg font-bold text-brand">{hhmm(e.start_time)}</div>
            <div className={clsx('flex min-w-0 flex-1 items-center gap-2.5 rounded-2xl px-3.5 py-2.5', CATEGORY_TINT[e.category] ?? 'bg-tint-1')}>
              <span className="size-2 shrink-0 rounded-full" style={{ background: e.color }} aria-hidden />
              <div className="min-w-0">
                <div className={clsx('truncate text-[15px] font-medium', e.is_done && 'text-done line-through')}>{e.title}</div>
                <div className="text-xs text-muted">
                  {hhmm(e.start_time)}–{hhmm(e.end_time)} · {t(`common.category_${e.category}`)}
                </div>
              </div>
            </div>
          </div>
        ))
      )}
    </Tile>
  )
}

function CoachTile() {
  const { t } = useTranslation()
  const { data, error, isFetching, refetch } = useWeeklyInsight()
  const [expanded, setExpanded] = useState(false)

  const paragraphs = (data?.content ?? '').split('\n\n').map((p) => p.trim()).filter(Boolean)
  const status = error instanceof ApiError ? error.status : 0
  const errorText = status === 429 ? t('ov.err_quota') : status === 401 ? t('ov.err_signin') : t('ov.err_load')

  return (
    <Tile className="flex flex-[1_1_300px] flex-col gap-3.5 bg-coach text-on-coach">
      <div className="flex items-center justify-between gap-2">
        <Eyebrow className="flex items-center gap-2">
          <Sparkles size={16} aria-hidden />
          {t('ov.week_summary')}
        </Eyebrow>
        <button
          type="button"
          onClick={() => void refetch()}
          disabled={isFetching}
          aria-label={t('ov.refresh_insight')}
          className="-m-2 flex size-11 items-center justify-center rounded-full disabled:opacity-40"
        >
          <RotateCw size={17} aria-hidden className={isFetching ? 'animate-spin' : undefined} />
        </button>
      </div>
      {isFetching && !data ? (
        <p className="text-[15px]">{t('ov.generating')}</p>
      ) : error ? (
        <p className="text-[15px] font-semibold">{errorText}</p>
      ) : (
        <>
          {paragraphs.slice(0, expanded ? undefined : 1).map((p, i) => (
            <p
              key={i}
              className={i === 0 ? 'm-0 font-display text-[19px] leading-snug font-semibold' : 'm-0 text-[15px] leading-relaxed'}
            >
              {p}
            </p>
          ))}
          {paragraphs.length > 1 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="self-start text-[15px] font-semibold underline-offset-4 hover:underline"
            >
              {expanded ? t('ov.show_less') : t('ov.read_more')}
            </button>
          )}
          {data?.cached && <p className="text-xs opacity-75">{t('ov.refresh_note')}</p>}
        </>
      )}
      <div className="grow" />
      <Link to="/chat" className="text-[15px] font-semibold">{t('nav.coach')} →</Link>
    </Tile>
  )
}
