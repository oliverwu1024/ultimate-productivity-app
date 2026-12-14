import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight, Plus, Repeat, Sparkles } from 'lucide-react'
import clsx from 'clsx'
import { Tile } from '@/components/Tile'
import { AiParseDialog } from '@/components/AiParseDialog'
import { buttonClass } from '@/components/Modal'
import { isoDate } from '@/lib/dates'
import { isMultiDay, monthGrid, ribbonColor, spansDay, timeRange } from '@/lib/calendar'
import { keys, useCalendar, useToggleEventDone } from '@/lib/queries'
import type { CalendarEvent, ParsedCalendarFields } from '@/lib/types'
import { EventDialog } from './EventDialog'
import { CalendarAnalytics } from './CalendarAnalytics'

type DialogState = { kind: 'closed' } | { kind: 'add'; prefill?: ParsedCalendarFields } | { kind: 'edit'; event: CalendarEvent }

const firstOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1)

export function Calendar() {
  const { t, i18n } = useTranslation()
  const today = useMemo(() => new Date(new Date().setHours(0, 0, 0, 0)), [])
  const [month, setMonth] = useState(() => firstOf(today))
  const [selected, setSelected] = useState(today)
  const [dialog, setDialog] = useState<DialogState>({ kind: 'closed' })
  const [aiOpen, setAiOpen] = useState(false)

  const monthEnd = new Date(month.getFullYear(), month.getMonth() + 1, 1)
  const { data, isPending, error } = useCalendar(month, monthEnd)
  const toggleDone = useToggleEventDone(keys.calendar(isoDate(month), isoDate(monthEnd)))
  const events = data ?? []

  const selectedIso = isoDate(selected)
  const todayIso = isoDate(today)
  const dayEvents = events
    .filter((e) => spansDay(e, selectedIso))
    .sort((a, b) => Number(isMultiDay(b)) - Number(isMultiDay(a)) || a.start_time.localeCompare(b.start_time))

  const monthTitle = new Intl.DateTimeFormat(i18n.language, { month: 'long', year: 'numeric' }).format(month)
  const weekdays = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(i18n.language, { weekday: 'short' }).format(new Date(2024, 0, 1 + i)))
  const now = Date.now()

  const shiftMonth = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1))
  const goToday = () => { setMonth(firstOf(today)); setSelected(today) }

  return (
    <main className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3 pt-2">
        <div>
          <h1 className="font-display text-4xl leading-[1.05] font-bold tracking-tighter text-brand sm:text-[52px]">{t('nav.calendar')}</h1>
          <p className="mt-2 text-[15px] text-muted">{monthTitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setAiOpen(true)} className={buttonClass.outline}>
            <Sparkles size={17} aria-hidden />{t('common.ai')}
          </button>
          <button type="button" onClick={() => setDialog({ kind: 'add' })} className={buttonClass.primary}>
            <Plus size={18} aria-hidden />{t('cal.add_event')}
          </button>
        </div>
      </div>

      {error && <p role="alert" className="rounded-3xl bg-tint-2 px-5 py-4 text-[15px] text-danger">{error.message}</p>}

      <div className="flex flex-wrap items-start gap-4">
        <Tile className="flex flex-[2_1_560px] flex-col gap-4 border border-line bg-card">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-2xl font-bold capitalize">{monthTitle}</h2>
            <div className="grow" />
            {(month.getTime() !== firstOf(today).getTime() || selectedIso !== todayIso) && (
              <button type="button" onClick={goToday} className="h-10 rounded-full border border-line px-4 text-sm font-semibold text-brand">
                {t('common.today')}
              </button>
            )}
            <button type="button" onClick={() => shiftMonth(-1)} aria-label={t('cal.prev_month')} className="flex size-10 items-center justify-center rounded-full text-brand hover:bg-bg">
              <ChevronLeft size={22} aria-hidden />
            </button>
            <button type="button" onClick={() => shiftMonth(1)} aria-label={t('cal.next_month')} className="flex size-10 items-center justify-center rounded-full text-brand hover:bg-bg">
              <ChevronRight size={22} aria-hidden />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-center text-xs font-semibold text-muted uppercase">
            {weekdays.map((w) => <div key={w}>{w}</div>)}
          </div>
          <div className={clsx('grid grid-cols-7 gap-1.5', isPending && 'animate-pulse')}>
            {monthGrid(month).map((d) => {
              const iso = isoDate(d)
              const inMonth = d.getMonth() === month.getMonth()
              const spanning = events.filter((e) => spansDay(e, iso))
              const single = spanning.filter((e) => !isMultiDay(e))
              const ribbons = spanning.filter(isMultiDay).slice(0, 3)
              const isSel = iso === selectedIso
              const isToday = iso === todayIso
              return (
                <button
                  key={iso}
                  type="button"
                  aria-pressed={isSel}
                  aria-label={`${new Intl.DateTimeFormat(i18n.language, { dateStyle: 'full' }).format(d)}, ${t('cal.events', { count: spanning.length })}`}
                  onClick={() => setSelected(d)}
                  className={clsx(
                    'flex min-h-16 flex-col items-start gap-1 rounded-2xl p-1.5 text-left transition-colors sm:min-h-22 sm:p-2',
                    isSel ? 'bg-nav-on text-on-nav-on' : inMonth ? 'bg-bg/70 hover:bg-bg' : 'text-done',
                  )}
                >
                  <span className={clsx(
                    'flex size-7 items-center justify-center rounded-full font-display text-sm font-bold',
                    isToday && !isSel && 'bg-danger text-white dark:text-[#1A1238]',
                    isToday && isSel && 'bg-accent text-on-accent',
                  )}>
                    {d.getDate()}
                  </span>
                  {single.length > 0 && (
                    <span className="flex flex-wrap items-center gap-0.5" aria-hidden>
                      {single.slice(0, 3).map((e) => (
                        <span key={e.id + e.start_time} className="size-1.5 rounded-full" style={{ background: e.color }} />
                      ))}
                      {single.length > 3 && <span className="text-[10px] font-bold leading-none">+{single.length - 3}</span>}
                    </span>
                  )}
                  {ribbons.length > 0 && (
                    <span className="mt-auto flex w-full flex-col gap-0.5" aria-hidden>
                      {ribbons.map((e) => <span key={e.id} className="h-[3px] w-full rounded-sm" style={{ background: ribbonColor(e.id) }} />)}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </Tile>

        <Tile className="flex flex-[1_1_320px] flex-col gap-3 bg-hero text-[#FFF4E6]">
          <div className="text-[13px] font-semibold tracking-[0.08em] text-hero-muted uppercase">
            {selectedIso === todayIso ? t('common.today') : new Intl.DateTimeFormat(i18n.language, { weekday: 'long' }).format(selected)}
          </div>
          <h2 className="font-display text-3xl leading-tight font-bold tracking-tight">
            {new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'long' }).format(selected)}
          </h2>
          {dayEvents.length === 0 ? (
            <p className="py-6 text-[15px] text-hero-muted">{t('cal.no_events_day')}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {dayEvents.map((e) => {
                const past = new Date(e.end_time).getTime() < now
                return (
                  <li key={e.id + e.start_time} className="flex items-stretch gap-1 rounded-2xl bg-[#FFF4E6]/8 transition-colors hover:bg-[#FFF4E6]/14">
                    <button type="button" onClick={() => setDialog({ kind: 'edit', event: e })} className="flex min-w-0 flex-1 items-start gap-3 p-3 text-left">
                      <span className="w-1 shrink-0 self-stretch rounded-full" style={{ background: e.color }} aria-hidden />
                      <span className="min-w-0">
                        <span className={clsx('block text-[15px] font-semibold', e.is_done && 'text-hero-muted line-through')}>{e.title}</span>
                        <span className="mt-0.5 block text-sm text-hero-muted">{timeRange(e, selectedIso, t, i18n.language)}</span>
                        <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="rounded-full bg-[#FFF4E6]/12 px-2 py-0.5 font-semibold">{t(`common.category_${e.category}`)}</span>
                          <span className="text-hero-muted">{t(`common.priority_${e.priority}`)}</span>
                          {e.is_recurring && <span className="flex items-center gap-1 text-hero-muted"><Repeat size={12} aria-hidden />{t('cal.repeats')}</span>}
                        </span>
                        {e.description && <span className="mt-1 block text-sm text-[#E6E0FF]">{e.description}</span>}
                      </span>
                    </button>
                    {past && (
                      <label className="flex shrink-0 cursor-pointer items-center px-3" title={e.is_done ? t('cal.mark_not_done') : t('cal.mark_done')}>
                        <input
                          type="checkbox"
                          checked={!!e.is_done}
                          onChange={() => toggleDone.mutate(e)}
                          aria-label={`${e.is_done ? t('cal.mark_not_done') : t('cal.mark_done')}: ${e.title}`}
                          className="size-5 accent-accent"
                        />
                      </label>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          <div className="grow" />
          <button type="button" onClick={() => setDialog({ kind: 'add' })} className="mt-2 flex min-h-11 items-center gap-2 self-start rounded-full bg-accent px-5 text-[15px] font-semibold text-on-accent">
            <Plus size={18} aria-hidden />{t('cal.add_event')}
          </button>
        </Tile>
      </div>

      <CalendarAnalytics events={events} month={month} />

      {dialog.kind !== 'closed' && (
        <EventDialog
          existing={dialog.kind === 'edit' ? dialog.event : undefined}
          prefill={dialog.kind === 'add' ? dialog.prefill : undefined}
          initialDay={selected}
          monthEvents={events}
          onClose={() => setDialog({ kind: 'closed' })}
        />
      )}
      {aiOpen && (
        <AiParseDialog
          surface="calendar"
          onClose={() => setAiOpen(false)}
          onParsed={(r) => {
            setAiOpen(false)
            setDialog({ kind: 'add', prefill: r.calendar ?? undefined })
          }}
        />
      )}
    </main>
  )
}
