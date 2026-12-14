import { expect, isoDay, mockApi, test, user, type Call } from './fixtures'

const admin = { ...user, is_admin: true }

const stats = { total_users: 2, signups_last_7d: 1, signups_last_30d: 2, signups_by_day: [{ date: isoDay(0), count: 1 }] }
const metrics = {
  user_counts: { total: 2, verified: 1, pro: 0, admin: 1, signups_24h: 0, signups_7d: 1, suspended: 0 },
  active_users: { dau: 1, wau: 2, mau: 2 },
  sleep_adoption_pct: 50,
  ai_requests_7d: 0,
  ai_estimated_cost_7d_usd: 0,
  top_ai_users_7d: [],
  installs_30d: { play: 3, apk: 1, other: 0, unknown: 0 },
  versions_30d: [{ version: '2.23.1 (154)', users: 4 }],
}
const target = {
  id: 'u2', email: 'reviewer@example.com', created_at: '2026-12-01T00:00:00Z', is_admin: false, is_pro: false,
  email_verified: true, last_seen_at: new Date().toISOString(), last_client: 'android', app_version: '2.23.1 (154)',
  install_source: 'play', suspended: false, events_30d: 7,
}
const days = Array.from({ length: 30 }, (_, i) => ({
  date: isoDay(i - 29), sleep: i === 29 ? 1 : 0, focus: i === 29 ? 2 : 0, checklist: 0, calendar: 0, ai: i === 28 ? 12 : 0, alarms: 0,
}))
const summary = {
  ...target, timezone: 'Asia/Manila', sleep_record_count: 1, session_count: 2, checklist_item_count: 0, calendar_event_count: 0,
  alarm_count: 0, ai_requests_total: 0, ai_input_tokens_total: 0, ai_output_tokens_total: 0, ai_estimated_cost_usd: 0,
  last_activity_at: null, device_model: 'Google Pixel 7a', os_version: 'Android 15 (API 35)',
  suspended_at: null, suspended_reason: null, daily_activity: days,
  ai_daily_limit: null, ai_default_limit: 50, ai_requests_today: 4, ai_requests_30d: 12, ai_estimated_cost_30d_usd: 0.4,
  recent_activity: [{ kind: 'focus', at: new Date().toISOString(), n: 1 }, { kind: 'ai', at: new Date().toISOString(), n: 12 }],
}

function routes(extra: Record<string, (c: Call) => unknown> = {}) {
  return {
    'GET /auth/me': () => admin,
    'GET /admin/stats': () => stats,
    'GET /admin/metrics': () => metrics,
    'GET /admin/users': (c: Call) => ({
      users: c.query.get('q') === 'nobody' ? [] : [target],
      total: c.query.get('q') === 'nobody' ? 0 : 120,
      page: Number(c.query.get('page')),
      page_size: 50,
    }),
    'GET /admin/users/u2/summary': () => summary,
    ...extra,
  }
}

test('lists users a page at a time with server-side search and filters', async ({ signedIn: page }) => {
  const calls = await mockApi(page, routes())
  await page.goto('/admin')
  await expect(page.getByText('reviewer@example.com')).toBeVisible()
  await expect(page.getByText('1–50 of 120')).toBeVisible()
  await expect(page.getByText('Android · 2.23.1 (154) · Play Store')).toBeVisible()

  await page.getByRole('button', { name: 'Next page' }).click()
  await expect(page.getByText('51–100 of 120')).toBeVisible()

  await page.getByRole('combobox', { name: 'Install source' }).selectOption('apk')
  await expect(page.getByText('1–50 of 120')).toBeVisible()
  await page.getByPlaceholder('Search email').fill('nobody')
  await expect(page.getByText('No users match these filters.')).toBeVisible()

  const last = calls.filter((c) => c.path === '/admin/users').at(-1)!
  expect(last.query.get('q')).toBe('nobody')
  expect(last.query.get('install')).toBe('apk')
  expect(last.query.get('page')).toBe('1')
})

test('user panel shows build, 30-day activity and recent events', async ({ signedIn: page }) => {
  await mockApi(page, routes())
  await page.goto('/admin')
  await page.getByRole('button', { name: /reviewer@example.com/ }).click()
  await expect(page.getByText('Google Pixel 7a')).toBeVisible()
  await expect(page.getByText('Asia/Manila')).toBeVisible()
  await expect(page.getByRole('heading', { name: /Daily activity/ })).toContainText('15 events')
  await page.getByRole('button', { name: 'Show table' }).click()
  await expect(page.getByRole('cell', { name: '2', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Recent activity' })).toBeVisible()
  await expect(page.getByText('AI · 12 requests that day')).toBeVisible()
  await expect(page.getByText('4 / 50')).toBeVisible()
})

test('sets and resets a per-user AI daily limit', async ({ signedIn: page }) => {
  let limit: number | null = null
  const calls = await mockApi(page, routes({
    'GET /admin/users/u2/summary': () => ({ ...summary, ai_daily_limit: limit }),
    'POST /admin/users/u2/ai-limit': (c) => { limit = (c.body as { limit: number | null }).limit; return {} },
  }))
  await page.goto('/admin')
  await page.getByRole('button', { name: /reviewer@example.com/ }).click()
  const input = page.getByLabel(/Daily AI limit/)
  await expect(input).toHaveValue('50')
  await input.fill('25')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('4 / 25')).toBeVisible()
  await expect(page.getByText('(custom; default 50)')).toBeVisible()
  await page.getByRole('button', { name: 'Reset to default' }).click()
  await expect(page.getByText('4 / 50')).toBeVisible()
  expect(calls.filter((c) => c.path === '/admin/users/u2/ai-limit').map((c) => c.body)).toEqual([{ limit: 25 }, { limit: null }])
})

test('suspend sends the reason; delete needs the typed email', async ({ signedIn: page }) => {
  const calls = await mockApi(page, routes({
    'POST /admin/users/u2/suspend': () => ({}),
    'POST /admin/users/u2/delete': () => ({}),
  }))
  await page.goto('/admin')
  await page.getByRole('button', { name: /reviewer@example.com/ }).click()

  await page.getByRole('button', { name: 'Suspend account' }).click()
  await page.getByLabel(/Reason/).fill('spam')
  await page.getByRole('dialog').getByRole('button', { name: 'Suspend account' }).click()
  await expect(page.getByText('Account suspended.')).toBeVisible()
  expect(calls.find((c) => c.path === '/admin/users/u2/suspend')?.body).toEqual({ reason: 'spam' })

  await page.getByRole('button', { name: 'Delete account' }).click()
  const confirm = page.getByRole('dialog').getByRole('button', { name: 'Delete forever' })
  await expect(confirm).toBeDisabled()
  await page.getByLabel(/Type reviewer@example.com/).fill('reviewer@example.com')
  await confirm.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(calls.find((c) => c.path === '/admin/users/u2/delete')?.body).toEqual({ confirm_email: 'reviewer@example.com' })
})
