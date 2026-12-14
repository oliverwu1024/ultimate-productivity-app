import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import clsx from 'clsx'
import { ApiError } from '@/lib/api'
import { isoDate, parseIsoDate } from '@/lib/dates'
import { MASK_EVERY_DAY, MASK_WEEKDAYS, MASK_WEEKENDS, priorityChip, weekdayName } from '@/lib/checklist'
import { useCreateCalendarEvent, useDeleteChecklist, useSaveChecklist } from '@/lib/queries'
import type { ChecklistInput, ChecklistItem, ParsedChecklistFields } from '@/lib/types'
import { ConfirmDialog, Modal } from '@/components/Modal'
import { buttonClass, fieldClass, labelClass } from '@/components/styles'
import { useToday } from '@/lib/clock'

type Mode = 'oneoff' | 'recurring' | 'untildue'

const MODES: { mode: Mode; label: string; desc: string; dateLabel: string }[] = [
  { mode: 'oneoff', label: 'common.today', desc: 'chk.mode_desc_oneoff', dateLabel: 'chk.field_on' },
  { mode: 'recurring', label: 'chk.mode_repeat', desc: 'chk.mode_desc_recurring', dateLabel: 'chk.field_starts' },
  { mode: 'untildue', label: 'chk.mode_by_due', desc: 'chk.mode_desc_untildue', dateLabel: 'chk.field_due' },
]

const PRIORITIES = [
  { value: 2, key: 'common.priority_high' },
  { value: 1, key: 'common.priority_medium' },
  { value: 0, key: 'common.priority_low' },
]

export function ItemDialog({
  existing, prefill, initialDay, onClose,
}: {
  existing?: ChecklistItem
  prefill?: ParsedChecklistFields
  initialDay: Date
  onClose: () => void
}) {
  const today = useToday()
  const { t, i18n } = useTranslation()
  const save = useSaveChecklist()
  const remove = useDeleteChecklist()
  const schedule = useCreateCalendarEvent()

  const [title, setTitle] = useState(existing?.title ?? prefill?.title ?? '')
  const [description, setDescription] = useState(existing?.description ?? prefill?.description ?? '')
  const [dueDate, setDueDate] = useState(existing?.due_date ?? prefill?.due_date ?? isoDate(initialDay))
  const [estimate, setEstimate] = useState(String(existing?.estimated_minutes ?? prefill?.estimated_minutes ?? ''))
  const [priority, setPriority] = useState(existing?.priority ?? prefill?.priority ?? 1)
  const [mode, setMode] = useState<Mode>(
    (existing?.recurrence_days_mask ?? 0) !== 0 ? 'recurring' : existing?.show_until_due ? 'untildue' : 'oneoff',
  )
  const [mask, setMask] = useState(existing?.recurrence_days_mask ?? 0)
  const [error, setError] = useState<string | null>(null)
  const [scheduledMsg, setScheduledMsg] = useState<string | null>(null)
  const [askIncludeToday, setAskIncludeToday] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const busy = save.isPending || remove.isPending || schedule.isPending
  const effectiveMask = mode === 'recurring' ? (mask === 0 ? MASK_EVERY_DAY : mask) : 0
  const modeMeta = MODES.find((m) => m.mode === mode)!
  const errText = (e: unknown) => (e instanceof ApiError ? e.message : String(e))

  /** Validated payload, or null after setting an error. */
  const buildInput = (): ChecklistInput | null => {
    if (!title.trim()) {
      setError(t('cal.err_title_required'))
      return null
    }
    let est: number | null = null
    if (estimate.trim()) {
      const n = Number(estimate)
      if (!Number.isInteger(n) || n <= 0) {
        setError(t('chk.err_est_positive'))
        return null
      }
      est = n
    }
    return {
      title: title.trim(),
      description: description.trim() ? description : null,
      due_date: dueDate,
      estimated_minutes: est,
      priority,
      recurrence_days_mask: effectiveMask,
      show_until_due: mode === 'untildue',
    }
  }

  const doSave = async (alsoToday: boolean) => {
    const input = buildInput()
    if (!input) return
    setError(null)
    try {
      await save.mutateAsync({ id: existing?.id, input })
      if (alsoToday && !existing) {
        // A separate one-off for today next to the new recurring schedule.
        // Non-fatal if it fails: the main item is already saved.
        await save
          .mutateAsync({ input: { ...input, due_date: isoDate(new Date()), recurrence_days_mask: 0, show_until_due: false } })
          .catch(() => undefined)
      }
      onClose()
    } catch (e) {
      setError(errText(e))
    }
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (busy || !buildInput()) return
    const todayBit = 1 << new Date().getDay()
    if (!existing && mode === 'recurring' && (effectiveMask & todayBit) === 0) setAskIncludeToday(true)
    else void doSave(false)
  }

  /** "Schedule…": turn the todo into a calendar block at 09:00 on its date. */
  const onSchedule = async () => {
    if (busy) return
    if (!title.trim()) {
      setError(t('chk.err_title_before_schedule'))
      return
    }
    const minutes = Number(estimate) > 0 ? Number(estimate) : 60
    const start = parseIsoDate(dueDate)
    start.setHours(9, 0, 0, 0)
    const end = new Date(start.getTime() + minutes * 60_000)
    setError(null)
    setScheduledMsg(null)
    try {
      await schedule.mutateAsync({
        title: title.trim(),
        description: description.trim() ? description : null,
        start_time: start.toISOString(),
        end_time: end.toISOString(),
        category: 'other',
        priority: priority === 2 ? 'high' : priority === 0 ? 'low' : 'medium',
        is_recurring: false,
        recurrence_rule: null,
        color: null,
        is_done: null,
        reminder_minutes: null,
      })
      const when = new Intl.DateTimeFormat(i18n.language, {
        weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
      }).format(start)
      setScheduledMsg(t('chk.scheduled_msg', { when }))
    } catch (e) {
      setError(errText(e))
    }
  }

  const onDelete = async () => {
    setConfirmDelete(false)
    if (!existing) return
    try {
      await remove.mutateAsync(existing.id)
      onClose()
    } catch (e) {
      setError(errText(e))
    }
  }

  return (
    <>
      <Modal onClose={onClose} labelledBy="item-title">
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <h2 id="item-title" className="font-display text-2xl font-bold">
            {existing ? t('chk.edit_item') : t('chk.new_item')}
          </h2>

          <label className={labelClass}>
            {t('cal.field_title')}
            <input type="text" required autoFocus value={title} onChange={(e) => setTitle(e.target.value)} className={fieldClass} />
          </label>

          <label className={labelClass}>
            {t('cal.field_description')}
            <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className={fieldClass} />
          </label>

          <fieldset>
            <legend className={labelClass}>{t('chk.schedule')}</legend>
            <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-full bg-bg p-1">
              {MODES.map((m) => (
                <button
                  key={m.mode}
                  type="button"
                  aria-pressed={mode === m.mode}
                  onClick={() => setMode(m.mode)}
                  className={clsx(
                    'min-h-10 rounded-full text-sm font-semibold',
                    mode === m.mode ? 'bg-nav-on text-on-nav-on' : 'text-muted hover:text-text',
                  )}
                >
                  {t(m.label)}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-sm text-muted">{t(modeMeta.desc)}</p>
          </fieldset>

          {mode === 'recurring' && (
            <fieldset>
              <legend className={labelClass}>{t('chk.days')}</legend>
              <div className="mt-1.5 flex gap-1.5">
                {[0, 1, 2, 3, 4, 5, 6].map((b) => {
                  const on = ((mask >> b) & 1) === 1
                  return (
                    <button
                      key={b}
                      type="button"
                      aria-pressed={on}
                      aria-label={weekdayName(b, i18n.language, 'long')}
                      onClick={() => setMask((m) => m ^ (1 << b))}
                      className={clsx(
                        'min-h-10 flex-1 rounded-full text-sm font-semibold',
                        on ? 'bg-nav-on text-on-nav-on' : 'border border-line text-muted hover:text-text',
                      )}
                    >
                      {weekdayName(b, i18n.language, 'narrow')}
                    </button>
                  )
                })}
              </div>
              <div className="mt-2 flex gap-4 text-sm font-semibold text-muted">
                {[[MASK_EVERY_DAY, 'chk.every_day'], [MASK_WEEKDAYS, 'chk.weekdays'], [MASK_WEEKENDS, 'chk.weekends']].map(([m, k]) => (
                  <button key={k} type="button" onClick={() => setMask(m as number)} className="hover:text-text">
                    {t(k as string)}
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          <div className="grid grid-cols-2 gap-3">
            <label className={labelClass}>
              {t(modeMeta.dateLabel)}
              <input type="date" required value={dueDate} onChange={(e) => e.target.value && setDueDate(e.target.value)} className={fieldClass} />
            </label>
            <label className={labelClass}>
              {t('chk.est_minutes')}
              <input
                type="number" min={0} inputMode="numeric" value={estimate}
                onChange={(e) => setEstimate(e.target.value)} placeholder={t('chk.est_placeholder')} className={fieldClass}
              />
            </label>
          </div>

          <fieldset>
            <legend className={labelClass}>{t('cal.field_priority')}</legend>
            <div className="mt-1.5 flex gap-2">
              {PRIORITIES.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  aria-pressed={priority === p.value}
                  onClick={() => setPriority(p.value)}
                  className={clsx(
                    'min-h-10 flex-1 rounded-full text-sm font-semibold',
                    priority === p.value ? priorityChip(p.value) : 'border border-line text-muted hover:text-text',
                  )}
                >
                  {t(p.key)}
                </button>
              ))}
            </div>
          </fieldset>

          {error && <p role="alert" className="rounded-2xl bg-tint-2 px-4 py-3 text-sm text-danger">{error}</p>}
          {scheduledMsg && <p role="status" className="rounded-2xl bg-tint-3 px-4 py-3 text-sm">{scheduledMsg}</p>}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex gap-1">
              {existing && (
                <button type="button" onClick={() => setConfirmDelete(true)} disabled={busy} className={buttonClass.dangerGhost}>
                  {t('common.delete')}
                </button>
              )}
              <button type="button" onClick={() => void onSchedule()} disabled={busy} title={t('chk.schedule_tooltip')} className={buttonClass.ghost}>
                {t('chk.schedule_btn')}
              </button>
            </div>
            <div className="ml-auto flex gap-2">
              <button type="button" onClick={onClose} disabled={busy} className={buttonClass.ghost}>{t('common.cancel')}</button>
              <button type="submit" disabled={busy} className={buttonClass.primary}>
                {save.isPending ? t('common.saving') : t('common.save')}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {askIncludeToday && (
        <ConfirmDialog
          title={t('chk.include_today_q')}
          body={t('chk.include_today_body', { weekday: weekdayName(today.getDay(), i18n.language, 'long') })}
          confirmLabel={t('chk.include_yes')}
          cancelLabel={t('chk.include_no')}
          onConfirm={() => { setAskIncludeToday(false); void doSave(true) }}
          onCancel={() => { setAskIncludeToday(false); void doSave(false) }}
          onDismiss={() => setAskIncludeToday(false)}
        />
      )}
      {confirmDelete && (
        <ConfirmDialog
          title={t('chk.confirm_delete')}
          confirmLabel={t('common.delete')}
          cancelLabel={t('common.cancel')}
          danger
          onConfirm={() => void onDelete()}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </>
  )
}
