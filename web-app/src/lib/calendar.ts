import type { CalendarEvent, EventCategory, EventPriority } from './types'
import { hhmm, isoDate } from './dates'

export const CATEGORIES: EventCategory[] = ['study', 'project', 'exercise', 'personal', 'other']
export const PRIORITIES: EventPriority[] = ['high', 'medium', 'low']

/** The app's per-category defaults (backend default_color, Android). */
export const CATEGORY_COLOR: Record<EventCategory, string> = {
  study: '#4A90D9',
  project: '#E67E22',
  exercise: '#2ECC71',
  personal: '#9B59B6',
  other: '#95A5A6',
}

export const localDay = (ts: string) => isoDate(new Date(ts))

/** Event covers `day` (YYYY-MM-DD) anywhere between its local start and end dates. */
export const spansDay = (e: CalendarEvent, day: string) => localDay(e.start_time) <= day && day <= localDay(e.end_time)

export const isMultiDay = (e: CalendarEvent) => localDay(e.start_time) !== localDay(e.end_time)

/** No all-day flag in the schema: 00:00 → 23:59 local, same rule as Android. */
export function isAllDay(e: { start_time: string; end_time: string }): boolean {
  const s = new Date(e.start_time)
  const en = new Date(e.end_time)
  return s.getHours() === 0 && s.getMinutes() === 0 && en.getHours() === 23 && en.getMinutes() === 59
}

const RIBBON_PALETTE = ['#4A90D9', '#E67E22', '#2ECC71', '#9B59B6', '#E74C3C', '#F1C40F', '#1ABC9C', '#FF6F61']

/** Month-grid ribbon colour from the event id — Java String.hashCode, so a
 *  given event gets the same stripe on Android and web. */
export function ribbonColor(id: string): string {
  let h = 0
  for (const ch of id) h = (Math.imul(h, 31) + ch.codePointAt(0)!) | 0
  return RIBBON_PALETTE[Math.abs(h) % RIBBON_PALETTE.length]
}

/** <input type="datetime-local"> value for a timestamp, in local time. */
export function toLocalInput(ts: string | Date): string {
  const d = typeof ts === 'string' ? new Date(ts) : ts
  return `${isoDate(d)}T${hhmm(d.toISOString())}`
}

/** Parse a datetime-local value as local time; null if invalid. */
export function fromLocalInput(v: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(v)
  if (!m) return null
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])
  return Number.isNaN(d.getTime()) ? null : d
}

type T = (key: string, opts?: Record<string, unknown>) => string

/** Time text for an event as seen from `day`, with the multi-day variants. */
export function timeRange(e: CalendarEvent, day: string, t: T, lang: string): string {
  const s = new Date(e.start_time)
  const en = new Date(e.end_time)
  const wd = (d: Date) => new Intl.DateTimeFormat(lang, { weekday: 'short' }).format(d)
  const sd = localDay(e.start_time)
  const ed = localDay(e.end_time)
  if (sd === ed) return isAllDay(e) ? t('cal.field_all_day') : `${hhmm(e.start_time)} – ${hhmm(e.end_time)}`
  if (day === sd) return t('cal.time_multi_start', { start: hhmm(e.start_time), day: wd(en), time: hhmm(e.end_time) })
  if (day === ed) return t('cal.time_multi_end', { time: hhmm(e.end_time), day: wd(s), start: hhmm(e.start_time) })
  return t('cal.time_multi_all_day', { day: wd(s), time: hhmm(e.start_time) })
}

/** Monday-first grid of local dates covering `monthFirst`'s month: only the
 *  weeks it touches (4–6 rows), so no row is all next-month days. */
export function monthGrid(monthFirst: Date): Date[] {
  const offset = (monthFirst.getDay() + 6) % 7
  const days = new Date(monthFirst.getFullYear(), monthFirst.getMonth() + 1, 0).getDate()
  const cells = Math.ceil((offset + days) / 7) * 7
  return Array.from({ length: cells }, (_, i) => new Date(monthFirst.getFullYear(), monthFirst.getMonth(), 1 - offset + i))
}

export function fmtDuration(min: number): string {
  if (min <= 0) return '0m'
  const h = Math.floor(min / 60)
  const m = Math.round(min % 60)
  return h === 0 ? `${m}m` : m === 0 ? `${h}h` : `${h}h ${m}m`
}
