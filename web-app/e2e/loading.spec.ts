import { expect, mockApi, test } from './fixtures'

test('Chinese users get Chinese from the first paint; switching fetches the catalog', async ({ signedIn: page }) => {
  await page.addInitScript(() => localStorage.setItem('ultiq_lang', 'zh-Hans'))
  const seen: string[] = []
  page.on('request', (r) => { if (/zh-Han[st]/.test(r.url())) seen.push(new URL(r.url()).pathname) })
  await mockApi(page, { 'GET /*': () => [] })
  await page.goto('/checklist')
  // The first heading ever rendered is already Chinese (render waits for the catalog).
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('清单')
  expect(seen.some((p) => p.includes('zh-Hans'))).toBe(true)
  expect(seen.some((p) => p.includes('zh-Hant'))).toBe(false) // only the active language

  await page.getByLabel('语言').selectOption('zh-Hant')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('清單')
  await page.getByLabel('語言').selectOption('en')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Checklist')
})

test('a page chunk missing after a deploy reloads once and recovers', async ({ signedIn: page }) => {
  await mockApi(page, { 'GET /*': () => [] })
  let failed = false
  // First request for the Sleep page module 404s, as if a deploy removed it.
  await page.route(/\/src\/pages\/sleep\/Sleep\.tsx/, async (route) => {
    if (!failed) {
      failed = true
      return route.fulfill({ status: 404, body: '' })
    }
    return route.continue()
  })
  await page.goto('/sleep')
  await expect(page.getByRole('heading', { level: 1, name: 'Sleep' })).toBeVisible()
  expect(failed).toBe(true)
})
