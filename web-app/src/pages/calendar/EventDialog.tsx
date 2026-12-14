import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import clsx from 'clsx'
import { Repeat } from 'lucide-react'
import { ApiError } from '@/lib/api'
import { hhmm } from '@/lib/dates'
import { CATEGORIES, CATEGORY_COLOR, PRIORITIES, fromLocalInput, isAllDay, localDay, toLocalInput } from '@/lib/calendar'
import { useDeleteEvent, useSaveEvent } from '@/lib/queries'
import type { CalendarEvent, EventCategory, EventPriority, ParsedCalendarFields } from '@/lib/types'
import { ConfirmDialog, Modal } from '@/components/Modal'
import { buttonClass, fieldClass, labelClass } from '@/components/styles'

const REMINDERS: [number, string][] = [
  [5, 'cal.reminder_5m'], [15, 'cal.reminder_15m'], [30, 'cal.reminder_30m'], [60, 'cal.reminder_1h'],
  [120, 'cal.reminder_2h'], [240, 'cal.reminder_4h'], [1440, 'cal.reminder_1d'], [2880, 'cal.reminder_2d'], [10080, 'cal.reminder_1w'],
]

const chip = (on: boolean) =>
  clsx('min-h-10 rounded-full px-3.5 text-sm font-semibold', on ? 'bg-nav-on text-on-nav-on' : 'border border-line text-muted hover:text-text')

function defaultTimes(day: Date): [string, string] {
  const now = new Date()
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), now.getHours(), now.getMinutes())
  return [toLocalInput(start), toLocalInput(new Date(start.getTime() + 3_600_000))]
}

export function EventDialog({
  existing, prefill, initialDay, monthEvents, onClose,
}: {
  existing?: CalendarEvent
  prefill?: ParsedCalendarFields
  initialDay: Date
  monthEvents: CalendarEvent[]
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const save = useSaveEvent()
  const remove = useDeleteEvent()
  const [defStart, defEnd] = defaultTimes(initialDay)

  const init = {
    title: existing?.title ?? prefill?.title ?? '',
    description: existing?.description ?? prefill?.description ?? '',
    start: existing ? toLocalInput(existing.start_time) : prefill ? toLocalInput(prefill.start_time) : defStart,
    end: existing ? toLocalInput(existing.end_time) : prefill ? toLocalInput(prefill.end_time) : defEnd,
    allDay: existing ? isAllDay(existing) : false,
    category: (existing?.category ?? (CATEGORIES.includes(prefill?.category as EventCategory) ? prefill!.category : 'study')) as EventCategory,
    priority: (existing?.priority ?? (PRIORITIES.includes(prefill?.priority as EventPriority) ? prefill!.priority : 'medium')) as EventPriority,
    // null = app default (one 15-min reminder), [] = none, else exact picks.
    reminders: existing?.reminder_minutes ?? prefill?.reminder_minutes ?? null,
  }
  const [title, setTitle] = useState(init.title)
  const [description, setDescription] = useState(init.description)
  const [start, setStart] = useState(init.start)
  const [end, setEnd] = useState(init.end)
  const [allDay, setAllDay] = useState(init.allDay)
  const [category, setCategory] = useState(init.category)
  const [priority, setPriority] = useState(init.priority)
  const [reminders, setReminders] = useState<number[] | null>(init.reminders)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<null | 'discard' | 'delete'>(null)

  const busy = save.isPending || remove.isPending
  const dirty =
    title !== init.title || description !== init.description || start !== init.start || end !== init.end ||
    allDay !== init.allDay || category !== init.category || priority !== init.priority ||
    JSON.stringify(reminders) !== JSON.stringify(init.reminders)
  const attemptClose = () => (dirty ? setConfirm('discard') : onClose())

  /** Final [start, end] after all-day snapping (00:00 → 23:59 local). */
  const resolved = (): [Date, Date] | null => {
    const s = fromLocalInput(start)
    const e = fromLocalInput(end)
    if (!s || !e) return null
    if (allDay) {
      s.setHours(0, 0, 0, 0)
      e.setHours(23, 59, 0, 0)
    }
    return [s, e]
  }

  // Changing start moves end by the same delta, keeping the duration.
  const onStartChange = (v: string) => {
    const prev = fromLocalInput(start)
    const next = fromLocalInput(v)
    const e = fromLocalInput(end)
    if (prev && next && e) setEnd(toLocalInput(new Date(e.getTime() + next.getTime() - prev.getTime())))
    setStart(v)
  }

  const range = resolved()
  const conflicts =
    range && range[0] < range[1]
      ? monthEvents.filter(
          (ev) => ev.id !== existing?.id && range[0] < new Date(ev.end_time) && range[1] > new Date(ev.start_time),
        )
      : []

  const onSubmit = async (ev: FormEvent) => {
    ev.preventDefault()
    if (busy) return
    if (!title.trim()) return setError(t('cal.err_title_required'))
    if (!fromLocalInput(start)) return setError(t('cal.err_invalid_start'))
    if (!fromLocalInput(end)) return setError(t('cal.err_invalid_end'))
    const [s, e] = resolved()!
    if (s >= e) return setError(t('cal.err_start_before_end'))
    setError(null)
    try {
      await save.mutateAsync({
        existing,
        input: {
          title: title.trim(),
          description: description.trim() ? description : null,
          start_time: s.toISOString(),
          end_time: e.toISOString(),
          category,
          priority,
          is_recurring: false,
          recurrence_rule: null,
          // Keep a custom colour (e.g. set on Android) unless the category
          // changed; null lets the server apply the category default.
          color: existing && existing.category === category ? existing.color : null,
          is_done: null,
          reminder_minutes: reminders,
          ...(existing ? {} : { event_tz: Intl.DateTimeFormat().resolvedOptions().timeZone }),
        },
      })
      onClose()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err))
    }
  }

  const doDelete = async (occurrenceOnly: boolean) => {
    setConfirm(null)
    if (!existing) return
    try {
      await remove.mutateAsync({ id: existing.id, occurrenceDate: occurrenceOnly ? localDay(existing.start_time) : undefined })
      onClose()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : String(err))
    }
  }

  const toggleReminder = (m: number) =>
    setReminders((r) => {
      const base = r ?? []
      return base.includes(m) ? base.filter((x) => x !== m) : [...base, m].sort((a, b) => a - b)
    })

  return (
    <>
      <Modal onClose={attemptClose} labelledBy="event-title">
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <h2 id="event-title" className="font-display text-2xl font-bold">
            {existing ? t('cal.edit_event') : t('cal.new_event')}
          </h2>
          {existing?.is_recurring && (
            <p className="flex items-center gap-2 rounded-2xl bg-tint-3 px-4 py-2.5 text-sm">
              <Repeat size={16} aria-hidden className="shrink-0" />{t('cal.series_note')}
            </p>
          )}

          <label className={labelClass}>
            {t('cal.field_title')}
            <input type="text" required autoFocus value={title} onChange={(e) => setTitle(e.target.value)} className={fieldClass} />
          </label>
          <label className={labelClass}>
            {t('cal.field_description')}
            <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className={fieldClass} />
          </label>

          <label className="flex min-h-11 items-center justify-between gap-3 text-sm font-semibold">
            {t('cal.field_all_day')}
            <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} className="size-5 accent-brand" />
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className={labelClass}>
              {t('cal.field_start')}
              {allDay ? (
                <input type="date" required value={start.slice(0, 10)} onChange={(e) => e.target.value && onStartChange(`${e.target.value}${start.slice(10)}`)} className={fieldClass} />
              ) : (
                <input type="datetime-local" required value={start} onChange={(e) => onStartChange(e.target.value)} className={fieldClass} />
              )}
            </label>
            <label className={labelClass}>
              {t('cal.field_end')}
              {allDay ? (
                <input type="date" required value={end.slice(0, 10)} onChange={(e) => e.target.value && setEnd(`${e.target.value}${end.slice(10)}`)} className={fieldClass} />
              ) : (
                <input type="datetime-local" required value={end} onChange={(e) => setEnd(e.target.value)} className={fieldClass} />
              )}
            </label>
          </div>

          {conflicts.length > 0 && (
            <div role="status" className="rounded-2xl bg-accent/25 px-4 py-3 text-sm">
              <p className="font-semibold">{t('cal.conflicts', { count: conflicts.length })}</p>
              <ul className="mt-1 text-muted">
                {conflicts.slice(0, 3).map((c) => (
                  <li key={c.id + c.start_time}>• {c.title} ({hhmm(c.start_time)}–{hhmm(c.end_time)})</li>
                ))}
                {conflicts.length > 3 && <li className="italic">{t('cal.more', { count: conflicts.length - 3 })}</li>}
              </ul>
            </div>
          )}

          <fieldset>
            <legend className={labelClass}>{t('cal.field_category')}</legend>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {CATEGORIES.map((c) => (
                <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className={clsx(chip(category === c), 'inline-flex items-center gap-2')}>
                  <span className="size-2.5 rounded-full" style={{ background: CATEGORY_COLOR[c] }} aria-hidden />
                  {t(`common.category_${c}`)}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className={labelClass}>{t('cal.field_priority')}</legend>
            <div className="mt-1.5 flex gap-2">
              {PRIORITIES.map((p) => (
                <button key={p} type="button" aria-pressed={priority === p} onClick={() => setPriority(p)} className={clsx(chip(priority === p), 'flex-1')}>
                  {t(`common.priority_${p}`)}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className={labelClass}>{t('cal.field_reminders')}</legend>
            <div className="mt-1.5 flex flex-wrap gap-2">
              <button type="button" aria-pressed={reminders === null} onClick={() => setReminders(null)} className={chip(reminders === null)}>{t('cal.reminder_default')}</button>
              <button type="button" aria-pressed={reminders?.length === 0} onClick={() => setReminders([])} className={chip(reminders?.length === 0)}>{t('cal.reminder_none')}</button>
              {REMINDERS.map(([m, k]) => {
                const on = !!reminders?.includes(m)
                return <button key={m} type="button" aria-pressed={on} onClick={() => toggleReminder(m)} className={chip(on)}>{t(k)}</button>
              })}
            </div>
          </fieldset>

          {error && <p role="alert" className="rounded-2xl bg-tint-2 px-4 py-3 text-sm text-danger">{error}</p>}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {existing ? (
              <button type="button" onClick={() => setConfirm('delete')} disabled={busy} className={buttonClass.dangerGhost}>{t('common.delete')}</button>
            ) : <span />}
            <div className="ml-auto flex gap-2">
              <button type="button" onClick={attemptClose} disabled={busy} className={buttonClass.ghost}>{t('common.cancel')}</button>
              <button type="submit" disabled={busy} className={buttonClass.primary}>{save.isPending ? t('common.saving') : t('common.save')}</button>
            </div>
          </div>
        </form>
      </Modal>

      {confirm === 'discard' && (
        <ConfirmDialog
          title={t('cal.discard_q')}
          body={t('cal.discard_body')}
          confirmLabel={t('cal.discard')}
          cancelLabel={t('cal.keep_editing')}
          danger
          onConfirm={() => { setConfirm(null); onClose() }}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm === 'delete' && !existing?.is_recurring && (
        <ConfirmDialog
          title={t('cal.confirm_delete_one')}
          confirmLabel={t('common.delete')}
          cancelLabel={t('common.cancel')}
          danger
          onConfirm={() => void doDelete(false)}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm === 'delete' && existing?.is_recurring && (
        <Modal onClose={() => setConfirm(null)} labelledBy="del-title" className="max-w-sm">
          <h2 id="del-title" className="font-display text-xl font-bold">{t('cal.delete_repeat_q')}</h2>
          <p className="mt-2 text-[15px] text-muted">
            {new Intl.DateTimeFormat(i18n.language, { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(existing.start_time))}
            {' · '}{existing.title}
          </p>
          <div className="mt-6 flex flex-col gap-2">
            <button type="button" autoFocus onClick={() => void doDelete(true)} className={buttonClass.danger}>{t('cal.delete_this_one')}</button>
            <button type="button" onClick={() => void doDelete(false)} className={buttonClass.dangerGhost}>{t('cal.delete_series')}</button>
            <button type="button" onClick={() => setConfirm(null)} className={buttonClass.ghost}>{t('common.cancel')}</button>
          </div>
        </Modal>
      )}
    </>
  )
}

