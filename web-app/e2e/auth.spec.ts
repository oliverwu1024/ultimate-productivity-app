import { expect, mockApi, test, user } from './fixtures'

test('signed-out visitors are sent to /login; bad then good password', async ({ page, pageErrors: _ }) => {
  const calls = await mockApi(page, {
    'POST /auth/login': (c, route) =>
      (c.body as { password: string }).password === 'right'
        ? { token: 'tok123', user }
        : route.fulfill({ status: 401, json: { error: 'Invalid email or password' } }),
    'GET /*': () => [],
    'POST /ai/weekly-insight': () => ({ id: 'w', content: 'Hi', generated_at: '', cached: false }),
  })
  await page.goto('/checklist')
  await expect(page).toHaveURL(/\/login$/)
  await page.getByLabel('Email').fill('test@example.com')
  await page.getByLabel('Password').fill('wrong')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toHaveText('Invalid email or password')

  await page.getByLabel('Password').fill('right')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/checklist$/) // returns to where they were going
  expect(await page.evaluate(() => localStorage.getItem('ultiq_jwt'))).toBe('tok123')
  expect(calls.some((c) => c.path === '/auth/me')).toBe(false) // user came with the login response
})

test('reset link: token scrubbed from the URL, mismatch caught, success redirects', async ({ page, pageErrors: _ }) => {
  const calls = await mockApi(page, { 'POST /auth/password/reset': () => ({}) })
  await page.goto('/reset?token=abc123')
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()
  await expect(page).toHaveURL(/\/reset$/)
  await page.getByLabel('New password', { exact: true }).fill('Passw0rd!')
  await page.getByLabel('Confirm new password').fill('Nope0rd!')
  await page.getByRole('button', { name: 'Update password' }).click()
  await expect(page.getByRole('alert')).toHaveText("Passwords don't match")
  await page.getByLabel('Confirm new password').fill('Passw0rd!')
  await page.getByRole('button', { name: 'Update password' }).click()
  await expect(page).toHaveURL(/\/login$/, { timeout: 5000 })
  expect(calls.find((c) => c.path === '/auth/password/reset')?.body).toEqual({ token: 'abc123', new_password: 'Passw0rd!' })
})

test('verify-email posts the token exactly once', async ({ page, pageErrors: _ }) => {
  const calls = await mockApi(page, { 'POST /auth/verify-email': () => ({}) })
  await page.goto('/verify-email?token=good')
  await expect(page.getByText('Email verified')).toBeVisible()
  expect(calls.filter((c) => c.path === '/auth/verify-email')).toHaveLength(1)
})
