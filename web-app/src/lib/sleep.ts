import { isoDate } from './dates'
import type { SleepRecord } from './types'

/** A sleep belongs to the local calendar day it started on after shifting
 *  the clock back 6 h (Tue 02:00 bedtime → Monday's night). Must match
 *  backend tz::sleep_day_for and Android SleepDay.kt. */
export const SLEEP_DAY_SHIFT_HOURS = 6
export const sleepDay = (bedtime: string) => isoDate(new Date(new Date(bedtime).getTime() - SLEEP_DAY_SHIFT_HOURS * 3_600_000))

export const sleepMinutes = (r: SleepRecord) =>
  Math.max(0, (new Date(r.actual_wake_time).getTime() - new Date(r.actual_bedtime).getTime()) / 60_000)

export const EVENT_COLOR: Record<string, string> = { snore: '#7C8AFC', cough: '#FFC83D', sleep_talk: '#2ECC71' }
export const EVENT_LABEL: Record<string, string> = { snore: 'slp.event_snore', cough: 'slp.event_cough', sleep_talk: 'slp.event_talk' }
