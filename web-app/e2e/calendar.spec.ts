import { at, expect, mockApi, test } from './fixtures'

const base = { description: null, is_done: false, reminder_minutes: null, recurrence_rule: null, is_recurring: false }
const master = { ...base, id: 'r1', title: 'Morning run', start_time: at(-20, 8), end_time: at(-20, 9), category: 'exercise', priority: 'medium', color: '#123456', is_recurring: true, recurrence_rule: 'FREQ=DAILY' }
const events = () => [
  ...[-1, 0, 1].map((o) => ({ ...master, start_time: at(o, 8), end_time: at(o, 9) })),
  { ...base, id: 'e1', title: 'Lunch with Mia', start_time: at(0, 13), end_time: at(0, 14), category: 'personal', priority: 'low', color: '#9B59B6' },
]

test('editing one occurrence of a repeating event shifts the series', async ({ signedIn: page }) => {
  const calls = await mockApi(page, {
    'GET /calendar': (c) => (c.query.get('expand') === 'false' ? [master] : events()),
    'PUT /calendar/*': (c) => ({ ...(c.body as object), id: 'r1' }),
  })
  await page.goto('/calendar')
  await page.getByRole('button', { name: /Morning run/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit event' })
  await expect(dialog.getByText('Changes apply to every occurrence')).toBeVisible()
  const start = dialog.getByLabel('Start')
  await start.fill((await start.inputValue()).replace(/T08:00$/, 'T08:30'))
  await expect(dialog.getByLabel('End')).toHaveValue(/T09:30$/) // duration preserved
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)

  const put = calls.find((c) => c.method === 'PUT' && c.path === '/calendar/r1' && !c.query.has('occurrence_date'))!
  const body = put.body as { start_time: string; is_recurring: boolean; recurrence_rule: string; color: string }
  expect((Date.parse(body.start_time) - Date.parse(master.start_time)) / 60_000).toBe(30)
  expect(body).toMatchObject({ is_recurring: true, recurrence_rule: 'FREQ=DAILY', color: '#123456' })
})

test('deleting a repeating event can remove just this occurrence', async ({ signedIn: page }) => {
  const calls = await mockApi(page, {
    'GET /calendar': () => events(),
    'DELETE /calendar/*': (_c, route) => route.fulfill({ status: 204, body: '' }),
  })
  await page.goto('/calendar')
  await page.getByRole('button', { name: /Morning run/ }).click()
  await page.getByRole('dialog', { name: 'Edit event' }).getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('button', { name: 'This event only' }).click()
  await expect.poll(() => calls.find((c) => c.method === 'DELETE')?.query.get('occurrence_date')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
})

test('new event: conflict warning, reminders, event_tz', async ({ signedIn: page }) => {
  const calls = await mockApi(page, { 'GET /calendar': () => events(), 'POST /calendar': (c) => ({ id: 'n1', ...(c.body as object) }) })
  await page.goto('/calendar')
  await page.getByRole('button', { name: 'Add event' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'New event' })
  await dialog.getByLabel('Title').fill('Study')
  const local = (h: number, m: number) => { const d = new Date(at(0, h, m)); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` }
  await dialog.getByLabel('Start').fill(local(13, 30))
  await dialog.getByLabel('End').fill(local(14, 30))
  await expect(dialog.getByRole('status')).toContainText('Lunch with Mia')
  await dialog.getByRole('button', { name: '15 min' }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toHaveCount(0)
  expect(calls.find((c) => c.method === 'POST' && c.path === '/calendar')?.body).toMatchObject({ reminder_minutes: [15], event_tz: 'Australia/Melbourne', color: null })
})
