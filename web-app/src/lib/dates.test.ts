import { describe, expect, it } from 'vitest'
import { addDays, epochDay, fmtMinutes, greetingKey, isoDate, parseIsoDate } from './dates'

describe('dates', () => {
  it('epochDay matches Java LocalDate.toEpochDay()', () => {
    expect(epochDay(new Date(1970, 0, 1))).toBe(0)
    expect(epochDay(new Date(2026, 11, 14))).toBe(20801)
    // local midnight vs late evening of the same local day agree
    expect(epochDay(new Date(2026, 11, 14, 23, 59))).toBe(20801)
  })

  it('isoDate / parseIsoDate use the local calendar day', () => {
    expect(isoDate(new Date(2026, 0, 2, 0, 30))).toBe('2026-01-02')
    expect(isoDate(parseIsoDate('2026-03-09'))).toBe('2026-03-09')
  })

  it('addDays crosses month, year and DST boundaries by calendar day', () => {
    expect(isoDate(addDays(new Date(2026, 11, 31), 1))).toBe('2027-01-01')
    // Melbourne DST ends 2026-04-05: still exactly one calendar day.
    expect(isoDate(addDays(new Date(2026, 3, 4, 12), 1))).toBe('2026-04-05')
  })

  it('fmtMinutes', () => {
    expect(fmtMinutes(0)).toBe('0m')
    expect(fmtMinutes(45)).toBe('45m')
    expect(fmtMinutes(120)).toBe('2h')
    expect(fmtMinutes(444)).toBe('7h 24m')
    expect(fmtMinutes(61)).toBe('1h 01m')
  })

  it('greetingKey by hour', () => {
    expect(greetingKey(new Date(2026, 0, 1, 8))).toBe('ov.greeting_morning')
    expect(greetingKey(new Date(2026, 0, 1, 13))).toBe('ov.greeting_afternoon')
    expect(greetingKey(new Date(2026, 0, 1, 19))).toBe('ov.greeting_evening')
  })
})
