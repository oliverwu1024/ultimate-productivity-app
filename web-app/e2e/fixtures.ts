import { test as base, expect, type Page, type Route } from '@playwright/test'

export type Call = { method: string; path: string; query: URLSearchParams; body: unknown }
type Handler = (call: Call, route: Route) => unknown | Promise<unknown>

export const user = {
  id: 'u1', email: 'test@example.com', created_at: '2026-01-01T00:00:00Z',
  sleep_target_minutes: 480, is_admin: false, email_verified: true, preferences: {},
}

/** A local-time timestamp `dayOff` days from now at hh:mm, as ISO. */
export function at(dayOff: number, h: number, m = 0): string {
  const d = new Date()
  d.setDate(d.getDate() + dayOff)
  d.setHours(h, m, 0, 0)
  return d.toISOString()
}

export function isoDay(dayOff = 0): string {
  const d = new Date()
  d.setDate(d.getDate() + dayOff)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * Mock the API. `routes` keys are "METHOD /path" (exact) or "METHOD /prefix*".
 * A handler's return value is sent as JSON; return undefined after calling
 * route.fulfill yourself for custom statuses. Unmatched calls → 404, and
 * /auth/me + /sync/ticket have sensible defaults.
 */
export async function mockApi(page: Page, routes: Record<string, Handler> = {}) {
  const calls: Call[] = []
  await page.route('**/api/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname.replace(/^\/api/, '')
    const raw = req.postData()
    const call: Call = { method: req.method(), path, query: url.searchParams, body: raw ? JSON.parse(raw) : null }
    calls.push(call)
    const key = `${call.method} ${path}`
    const match =
      routes[key] ??
      Object.entries(routes).find(([k]) => k.endsWith('*') && key.startsWith(k.slice(0, -1)))?.[1] ??
      (key === 'GET /auth/me' ? () => user : key === 'POST /sync/ticket' ? (_c: Call, r: Route) => r.fulfill({ status: 503, body: '' }) : undefined)
    if (!match) return route.fulfill({ status: 404, body: '' })
    const result = await match(call, route)
    if (result !== undefined) await route.fulfill({ json: result })
  })
  return calls
}

type Fixtures = { signedIn: Page; pageErrors: string[] }

export const test = base.extend<Fixtures>({
  pageErrors: async ({ page }, use) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(String(e)))
    await use(errors)
    expect(errors, 'uncaught page errors').toEqual([])
  },
  signedIn: async ({ page, pageErrors: _ }, use) => {
    await page.addInitScript(() => {
      localStorage.setItem('ultiq_jwt', 'test-token')
      localStorage.setItem('ultiq_lang', 'en')
      localStorage.setItem('ultiq_onboarding_dismissed', '1')
    })
    await use(page)
  },
})

export { expect }
