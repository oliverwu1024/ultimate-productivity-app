import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { isoDate, parseIsoDate } from './dates'

/** Re-check the clock every `intervalMs`, and right away when the tab comes
 *  back (timers are throttled in background tabs and stop during sleep). */
function useTick(intervalMs: number) {
  return useCallback(
    (onChange: () => void) => {
      const id = window.setInterval(onChange, intervalMs)
      const onVisible = () => { if (document.visibilityState === 'visible') onChange() }
      document.addEventListener('visibilitychange', onVisible)
      window.addEventListener('focus', onChange)
      return () => {
        window.clearInterval(id)
        document.removeEventListener('visibilitychange', onVisible)
        window.removeEventListener('focus', onChange)
      }
    },
    [intervalMs],
  )
}

/** Local midnight of the current day. Changes (and re-renders) only when the
 *  date rolls over, so a tab left open overnight moves to the new day. */
export function useToday(): Date {
  const subscribe = useTick(60_000)
  const iso = useSyncExternalStore(subscribe, () => isoDate(new Date()))
  return useMemo(() => parseIsoDate(iso), [iso])
}

/** Current time (epoch ms), floored to `resolutionMs`; re-renders once per step. */
export function useNow(resolutionMs = 60_000): number {
  const subscribe = useTick(Math.min(resolutionMs, 60_000))
  return useSyncExternalStore(subscribe, () => Math.floor(Date.now() / resolutionMs) * resolutionMs)
}
