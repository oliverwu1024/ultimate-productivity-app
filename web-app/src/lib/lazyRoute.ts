import { lazy, type ComponentType } from 'react'

const RELOAD_KEY = 'ultiq_chunk_reload'

/**
 * React.lazy for a named page export, plus recovery from a stale deploy:
 * each deploy deletes the previous build's hashed chunks, so a tab opened
 * before it can fail to fetch a page it hasn't loaded yet. Reload once to
 * pick up the new index.html (guarded so a genuinely broken chunk can't
 * reload-loop).
 */
export function lazyRoute<T extends Record<string, unknown>, K extends keyof T>(
  load: () => Promise<T>,
  name: K,
) {
  const Component = lazy(async () => {
    try {
      const mod = await load()
      sessionStorage.removeItem(RELOAD_KEY)
      return { default: mod[name] as ComponentType }
    } catch (err) {
      if (!sessionStorage.getItem(RELOAD_KEY)) {
        sessionStorage.setItem(RELOAD_KEY, '1')
        window.location.reload()
        return new Promise<never>(() => {}) // page is reloading
      }
      throw err
    }
  })
  return Object.assign(Component, { preload: load })
}

/** Warm every route chunk once the browser is idle, so later navigation is instant. */
export function preloadWhenIdle(loaders: Array<() => Promise<unknown>>) {
  const run = () => loaders.forEach((l) => void l().catch(() => {}))
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 4000 })
  else setTimeout(run, 2000)
}
