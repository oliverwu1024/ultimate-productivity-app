/** Local-calendar helpers. The API takes plain YYYY-MM-DD dates in the
 *  user's local day, same as the old dashboard (chrono::Local). */

export function isoDate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function addDays(d: Date, n: number): Date {
  const c = new Date(d)
  c.setDate(c.getDate() + n)
  return c
}

/** Parse a YYYY-MM-DD as a local date (new Date('2026-01-02') would be UTC). */
export function parseIsoDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** Days since 1970-01-01 for a local date — matches Java's LocalDate.toEpochDay(). */
export function epochDay(d: Date): number {
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000)
}

export function hhmm(isoTimestamp: string): string {
  const d = new Date(isoTimestamp)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function fmtMinutes(m: number): string {
  if (m <= 0) return '0m'
  const h = Math.floor(m / 60)
  const mins = Math.round(m - h * 60)
  if (h === 0) return `${mins}m`
  if (mins === 0) return `${h}h`
  return `${h}h ${String(mins).padStart(2, '0')}m`
}

export function greetingKey(d: Date): string {
  const h = d.getHours()
  if (h < 12) return 'ov.greeting_morning'
  if (h < 18) return 'ov.greeting_afternoon'
  return 'ov.greeting_evening'
}
