import { expect, mockApi, test } from './fixtures'

// Every page renders its heading with empty data and no uncaught errors.
const pages = [
  ['/checklist', 'Checklist'], ['/calendar', 'Calendar'], ['/sleep', 'Sleep'], ['/focus', 'Focus'],
  ['/correlations', 'Correlations'], ['/reports', 'Reports'], ['/chat', 'Coach'],
] as const

for (const [path, heading] of pages) {
  test(`${path} renders`, async ({ signedIn: page }) => {
    await mockApi(page, {
      'GET /sleep/stats': () => ({ avg_duration_minutes: 0, avg_quality: 0, total_records: 0, debt_minutes: 0, extra_minutes: 0, sleep_target_minutes: 480, avg_phone_pickups: 0 }),
      'GET /sessions/stats': () => ({ total_focus_minutes_today: 0, total_focus_minutes_week: 0, sessions_completed_today: 0, sessions_completed_week: 0, current_streak_days: 0, longest_streak_days: 0, avg_phone_pickups_per_session: 0, total_phone_pickups_today: 0, top_tags: [] }),
      'GET /*': () => [],
    })
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
  })
}

test('overview renders live tiles', async ({ signedIn: page }) => {
  await mockApi(page, {
    'POST /ai/weekly-insight': () => ({ id: 'w', content: 'Stop focusing by 21:00.\n\nMore detail here.', generated_at: '', cached: true }),
    'GET /sessions/stats': () => ({ current_streak_days: 4 }),
    'GET /*': () => [],
  })
  await page.goto('/')
  await expect(page.getByText('Stop focusing by 21:00.')).toBeVisible()
  await page.getByRole('button', { name: 'Read more' }).click()
  await expect(page.getByText('More detail here.')).toBeVisible()
  await expect(page.getByText('4 day streak')).toBeVisible()
})

test('dark mode toggles and persists', async ({ signedIn: page }) => {
  await mockApi(page, { 'GET /*': () => [], 'POST /ai/weekly-insight': () => ({ id: 'w', content: 'x', generated_at: '', cached: false }) })
  await page.goto('/')
  await page.getByRole('button', { name: 'Dark' }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await page.reload()
  await expect(page.locator('html')).toHaveClass(/dark/)
})
