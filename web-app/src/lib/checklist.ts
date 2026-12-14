import type { ChecklistItem } from './types'
import { epochDay, parseIsoDate } from './dates'

// Same rules as the Android app and the old dashboard's ChecklistItem impl.

export const isRecurring = (i: ChecklistItem) => (i.recurrence_days_mask ?? 0) !== 0

export function isDoneOn(i: ChecklistItem, day: Date): boolean {
  if (!isRecurring(i)) return i.completed
  const e = epochDay(day)
  const days = i.completed_epoch_days ?? []
  return days.length > 0 ? days.includes(e) : i.last_completed_epoch_day === e
}

export function showsOn(i: ChecklistItem, day: Date): boolean {
  const due = parseIsoDate(i.due_date)
  const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate())
  if (isRecurring(i)) {
    const bit = 1 << dayStart.getDay() // Sun = bit 0
    return ((i.recurrence_days_mask ?? 0) & bit) !== 0 && due <= dayStart
  }
  if (i.show_until_due) return dayStart <= due && !i.completed
  return due.getTime() === dayStart.getTime()
}

/** Optimistic local copy of an item after toggling it for `day`. */
export function toggledOn(i: ChecklistItem, day: Date): ChecklistItem {
  const done = isDoneOn(i, day)
  if (!isRecurring(i)) return { ...i, completed: !done }
  const e = epochDay(day)
  const days = i.completed_epoch_days ?? []
  return { ...i, completed_epoch_days: done ? days.filter((d) => d !== e) : [...days, e] }
}

export const MASK_EVERY_DAY = 0b1111111
export const MASK_WEEKDAYS = 0b0111110
export const MASK_WEEKENDS = 0b1000001

/** Localised weekday name; i = 0 (Sun) … 6 (Sat), the recurrence-mask bit order. */
export function weekdayName(i: number, lang: string, style: 'short' | 'long' | 'narrow' = 'short'): string {
  return new Intl.DateTimeFormat(lang, { weekday: style }).format(new Date(2023, 11, 31 + i))
}

type T = (key: string, opts?: Record<string, unknown>) => string

/** Same wording as Android's scheduleLabel. */
export function scheduleLabel(i: ChecklistItem, t: T, lang: string): string | null {
  const mask = i.recurrence_days_mask ?? 0
  if (mask !== 0) {
    if (mask === MASK_EVERY_DAY) return t('chk.every_day')
    if (mask === MASK_WEEKDAYS) return t('chk.weekdays')
    if (mask === MASK_WEEKENDS) return t('chk.weekends')
    const days = [0, 1, 2, 3, 4, 5, 6].filter((b) => (mask >> b) & 1).map((b) => weekdayName(b, lang))
    return t('chk.repeats', { days: days.join(', ') })
  }
  if (i.show_until_due) {
    const date = new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric' }).format(parseIsoDate(i.due_date))
    return t('chk.due_summary', { date })
  }
  return null
}

/** Pill colours for High / Medium / Low. */
export function priorityChip(p: number): string {
  if (p === 2) return 'bg-danger text-white dark:text-[#1A1238]'
  if (p === 0) return 'bg-tint-3 text-text'
  return 'bg-accent text-on-accent'
}
