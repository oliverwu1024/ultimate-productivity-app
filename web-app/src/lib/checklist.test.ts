import type { TFunction } from 'i18next'
import { describe, expect, it } from 'vitest'
import { epochDay } from './dates'
import { isDoneOn, scheduleLabel, showsOn, toggledOn, MASK_EVERY_DAY, MASK_WEEKDAYS } from './checklist'
import type { ChecklistItem } from './types'

const item = (over: Partial<ChecklistItem>): ChecklistItem => ({ id: 'x', title: 'T', due_date: '2026-12-14', priority: 1, completed: false, ...over })
const mon = new Date(2026, 11, 14) // Monday
const tue = new Date(2026, 11, 15)
const sat = new Date(2026, 11, 19)

describe('showsOn', () => {
  it('one-off: only on its due date', () => {
    expect(showsOn(item({}), mon)).toBe(true)
    expect(showsOn(item({}), tue)).toBe(false)
  })

  it('recurring: weekday bit set and on/after the start date', () => {
    const r = item({ due_date: '2026-12-01', recurrence_days_mask: MASK_WEEKDAYS })
    expect(showsOn(r, mon)).toBe(true)
    expect(showsOn(r, sat)).toBe(false)
    expect(showsOn(item({ due_date: '2026-12-20', recurrence_days_mask: MASK_EVERY_DAY }), mon)).toBe(false)
  })

  it('show-until-due: every day up to the due date, until completed', () => {
    const u = item({ due_date: '2026-12-17', show_until_due: true })
    expect(showsOn(u, mon)).toBe(true)
    expect(showsOn(u, new Date(2026, 11, 17))).toBe(true)
    expect(showsOn(u, new Date(2026, 11, 18))).toBe(false)
    expect(showsOn({ ...u, completed: true }, mon)).toBe(false)
  })

  it('ignores the time of day of the checked date', () => {
    expect(showsOn(item({}), new Date(2026, 11, 14, 23, 30))).toBe(true)
  })
})

describe('isDoneOn / toggledOn', () => {
  it('one-off uses the completed flag', () => {
    expect(isDoneOn(item({ completed: true }), tue)).toBe(true)
    expect(toggledOn(item({}), mon).completed).toBe(true)
  })

  it('recurring is per day: ticking Tuesday leaves Monday alone', () => {
    const r = item({ recurrence_days_mask: MASK_EVERY_DAY, completed_epoch_days: [epochDay(mon)] })
    expect(isDoneOn(r, mon)).toBe(true)
    expect(isDoneOn(r, tue)).toBe(false)
    const t = toggledOn(r, tue)
    expect(isDoneOn(t, mon)).toBe(true)
    expect(isDoneOn(t, tue)).toBe(true)
    expect(isDoneOn(toggledOn(t, mon), mon)).toBe(false)
  })

  it('falls back to the legacy single-day stamp', () => {
    const legacy = item({ recurrence_days_mask: MASK_EVERY_DAY, last_completed_epoch_day: epochDay(mon) })
    expect(isDoneOn(legacy, mon)).toBe(true)
    expect(isDoneOn(legacy, tue)).toBe(false)
  })
})

describe('scheduleLabel', () => {
  const t = ((k: string, o?: Record<string, unknown>) => (o ? `${k}:${JSON.stringify(o)}` : k)) as unknown as TFunction
  it('named masks and custom days', () => {
    expect(scheduleLabel(item({ recurrence_days_mask: MASK_EVERY_DAY }), t, 'en')).toBe('chk.every_day')
    expect(scheduleLabel(item({ recurrence_days_mask: MASK_WEEKDAYS }), t, 'en')).toBe('chk.weekdays')
    expect(scheduleLabel(item({ recurrence_days_mask: 0b0001010 }), t, 'en')).toBe('chk.repeats:{"days":"Mon, Wed"}')
    expect(scheduleLabel(item({ show_until_due: true, due_date: '2026-12-17' }), t, 'en')).toBe('chk.due_summary:{"date":"Dec 17"}')
    expect(scheduleLabel(item({}), t, 'en')).toBeNull()
  })
})
