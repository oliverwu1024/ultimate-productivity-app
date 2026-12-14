/** Analytics ranges for the Week / Month / 90d toggle. */
export const RANGES = [
  { key: 'common.range_week', days: 7, stats: 'week' },
  { key: 'common.range_month', days: 30, stats: 'month' },
  { key: 'common.range_90d', days: 90, stats: 'month' },
] as const
export type Range = (typeof RANGES)[number]
