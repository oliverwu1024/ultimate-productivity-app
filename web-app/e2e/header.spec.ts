import { expect, mockApi, test, user } from './fixtures'

// The header must be one clean row or the hamburger — never wrapped.
for (const width of [390, 900, 1440]) {
  for (const admin of [false, true]) {
    test(`header at ${width}px (${admin ? 'admin' : 'user'})`, async ({ signedIn: page }) => {
      await mockApi(page, { 'GET /auth/me': () => ({ ...user, is_admin: admin }), 'GET /*': () => [] })
      await page.setViewportSize({ width, height: 800 })
      await page.goto('/checklist')
      await expect(page.getByRole('heading', { level: 1, name: 'Checklist' })).toBeVisible()
      const layout = await page.evaluate(() => {
        const header = document.querySelector('header')!
        const kids = [...header.children].filter((el) => getComputedStyle(el).visibility !== 'hidden' && el.getBoundingClientRect().height > 0)
        const mids = kids.map((el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2 })
        return {
          oneLine: mids.every((m) => Math.abs(m - mids[0]) < 6),
          overflow: kids.some((el) => el.getBoundingClientRect().right > header.getBoundingClientRect().right + 1),
          inlineNav: !!header.querySelector(':scope > nav'),
        }
      })
      expect(layout.oneLine && !layout.overflow).toBe(true)
      if (width === 1440) expect(layout.inlineNav).toBe(true)
      if (width === 390) {
        expect(layout.inlineNav).toBe(false)
        await page.getByRole('button', { name: 'Open menu' }).click()
        await expect(page.locator('#main-menu').getByRole('link', { name: 'Admin' })).toHaveCount(admin ? 1 : 0)
        await page.locator('#main-menu').getByRole('link', { name: 'Sleep' }).click()
        await expect(page).toHaveURL(/\/sleep$/)
        await expect(page.locator('#main-menu')).toHaveCount(0)
      }
    })
  }
}
