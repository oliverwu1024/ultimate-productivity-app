// @vitest-environment happy-dom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isoDate } from './dates'
import { useNow, useToday } from './clock'

describe('clock hooks', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 14, 23, 59, 30)) })
  afterEach(() => vi.useRealTimers())

  it('useToday rolls over at midnight and useNow ticks per minute', async () => {
    const seen: string[] = []
    function Probe() {
      const today = useToday()
      const now = useNow()
      seen.push(`${isoDate(today)} ${new Date(now).toTimeString().slice(0, 5)}`)
      return null
    }
    const root = createRoot(document.createElement('div'))
    await act(async () => root.render(createElement(Probe)))
    expect(seen.at(-1)).toBe('2026-12-14 23:59')
    const renders = seen.length
    await act(async () => { vi.advanceTimersByTime(20_000) }) // 23:59:50 — nothing changes
    expect(seen.length).toBe(renders)
    await act(async () => { vi.advanceTimersByTime(60_000) }) // 00:00:50 next day
    expect(seen.at(-1)).toBe('2026-12-15 00:00')
    root.unmount()
  })
})
