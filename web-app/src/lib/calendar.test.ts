import type { TFunction } from 'i18next'
import { describe, expect, it } from 'vitest'
import { fromLocalInput, isAllDay, isMultiDay, monthGrid, ribbonColor, spansDay, timeRange, toLocalInput } from './calendar'
import type { CalendarEvent } from './types'

const ev = (start: Date, end: Date): CalendarEvent => ({
  id: 'e', title: 'E', start_time: start.toISOString(), end_time: end.toISOString(),
  category: 'study', priority: 'medium', is_recurring: false, color: '#4A90D9',
})

describe('ribbonColor', () => {
  it('matches Java String.hashCode % 8 so Android and web agree', () => {
    // "abc".hashCode() = 96354 → 96354 % 8 = 2
    expect(ribbonColor('abc')).toBe('#2ECC71')
    // Values computed with an independent Java hashCode implementation:
    // positive large hash 1716781005 → 5
    expect(ribbonColor('550e8400-e29b-41d4-a716-446655440000')).toBe('#F1C40F') // palette[5]
    // negative hash −1885019005 → |h| % 8 = 5, and −1483351720 → 0
    expect(ribbonColor('f47ac10b-58cc-4372-a567-0e02b2c3d479')).toBe('#F1C40F')
    expect(ribbonColor('123e4567-e89b-12d3-a456-426614174000')).toBe('#4A90D9')
  })
})

describe('monthGrid', () => {
  it('Monday-first, only the weeks the month touches', () => {
    const dec = monthGrid(new Date(2026, 11, 1)) // starts Tue
    expect(dec).toHaveLength(35)
    expect(dec[0].getDate()).toBe(30) // Mon 30 Nov
    const aug = monthGrid(new Date(2026, 7, 1)) // starts Sat, 31 days → 6 rows
    expect(aug).toHaveLength(42)
    const feb = monthGrid(new Date(2027, 1, 1)) // starts Mon, 28 days → 4 rows
    expect(feb).toHaveLength(28)
  })
})

describe('event helpers', () => {
  it('isAllDay: 00:00 → 23:59 local', () => {
    expect(isAllDay(ev(new Date(2026, 11, 14, 0, 0), new Date(2026, 11, 14, 23, 59)))).toBe(true)
    expect(isAllDay(ev(new Date(2026, 11, 14, 9), new Date(2026, 11, 14, 10)))).toBe(false)
  })

  it('multi-day events span every day in between', () => {
    const e = ev(new Date(2026, 11, 14, 18), new Date(2026, 11, 16, 12))
    expect(isMultiDay(e)).toBe(true)
    expect(['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'].map((d) => spansDay(e, d))).toEqual([false, true, true, true, false])
  })

  it('timeRange adapts to the viewed day', () => {
    const t = ((k: string, o?: Record<string, unknown>) => (o ? `${k}:${Object.values(o).join('|')}` : k)) as unknown as TFunction
    const e = ev(new Date(2026, 11, 14, 18), new Date(2026, 11, 16, 12))
    expect(timeRange(e, '2026-12-14', t, 'en')).toBe('cal.time_multi_start:18:00|Wed|12:00')
    expect(timeRange(e, '2026-12-15', t, 'en')).toBe('cal.time_multi_all_day:Mon|18:00')
    expect(timeRange(e, '2026-12-16', t, 'en')).toBe('cal.time_multi_end:12:00|Mon|18:00')
    expect(timeRange(ev(new Date(2026, 11, 14, 9), new Date(2026, 11, 14, 10, 30)), '2026-12-14', t, 'en')).toBe('09:00 – 10:30')
  })

  it('datetime-local round trip is local time', () => {
    expect(toLocalInput(new Date(2026, 11, 14, 9, 5))).toBe('2026-12-14T09:05')
    expect(fromLocalInput('2026-12-14T09:05')?.getTime()).toBe(new Date(2026, 11, 14, 9, 5).getTime())
    expect(fromLocalInput('garbage')).toBeNull()
  })
})
