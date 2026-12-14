import { describe, expect, it } from 'vitest'
import { sleepDay, sleepMinutes } from './sleep'

const local = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).toISOString()

describe('sleepDay (bedtime − 6 h, local)', () => {
  it('a post-midnight bedtime belongs to the previous night', () => {
    expect(sleepDay(local(15, 2))).toBe('2026-12-14')
    expect(sleepDay(local(15, 5, 59))).toBe('2026-12-14')
  })
  it('an evening bedtime or a daytime nap stays on its own day', () => {
    expect(sleepDay(local(15, 22))).toBe('2026-12-15')
    expect(sleepDay(local(15, 6))).toBe('2026-12-15')
    expect(sleepDay(local(15, 14))).toBe('2026-12-15')
  })
})

describe('sleepMinutes', () => {
  it('duration between bed and wake, never negative', () => {
    const r = { id: 's', actual_bedtime: local(14, 23, 40), actual_wake_time: local(15, 7, 4), quality_rating: 4, phone_pickups: 0 }
    expect(sleepMinutes(r)).toBe(444)
    expect(sleepMinutes({ ...r, actual_wake_time: r.actual_bedtime.replace('40', '00') })).toBe(0)
  })
})
