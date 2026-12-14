import { at, expect, isoDay, mockApi, test } from './fixtures'

type Item = Record<string, unknown> & { id: string }

function store() {
  const items: Item[] = [
    { id: 'c1', title: 'Review lecture notes', due_date: isoDay(0), priority: 2, completed: false, estimated_minutes: 45, created_at: at(-3, 9) },
    { id: 'c2', title: 'Gym', due_date: isoDay(-30), priority: 1, completed: false, recurrence_days_mask: 127, completed_epoch_days: [], created_at: at(-30, 9) },
    { id: 'c3', title: 'Lab report', due_date: isoDay(3), priority: 0, completed: false, show_until_due: true, created_at: at(-2, 9) },
  ]
  let n = 0
  return {
    items,
    routes: {
      'GET /checklist': () => items,
      'POST /checklist': (c: { body: unknown }) => {
        const it = { id: `n${n++}`, completed: false, created_at: new Date().toISOString(), ...(c.body as object) }
        items.push(it)
        return it
      },
      'DELETE /checklist/*': (c: { path: string }, route: { fulfill: (o: object) => Promise<void> }) => {
        items.splice(items.findIndex((i) => c.path.endsWith(i.id)), 1)
        return route.fulfill({ status: 204, body: '' })
      },
      'POST /checklist/*': (c: { path: string }) => {
        const [, , id, action, day] = c.path.split('/')
        const it = items.find((i) => i.id === id)!
        if (action === 'complete') it.completed = true
        if (action === 'uncomplete') it.completed = false
        if (action === 'complete-on') it.completed_epoch_days = [...(it.completed_epoch_days as number[]), Number(day)]
        if (action === 'uncomplete-on') it.completed_epoch_days = (it.completed_epoch_days as number[]).filter((d) => d !== Number(day))
        return it
      },
    },
  }
}

test('lists today, ticks a recurring item for today only', async ({ signedIn: page }) => {
  const s = store()
  const calls = await mockApi(page, s.routes)
  await page.goto('/checklist')
  await expect(page.getByRole('button', { name: /Lab report/ })).toBeVisible()
  await page.getByRole('checkbox', { name: /Gym/ }).click()
  await expect(page.getByRole('button', { name: 'Completed (1)' })).toBeVisible()
  const epochToday = Math.floor(Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()) / 86_400_000)
  expect(calls.some((c) => c.method === 'POST' && c.path === `/checklist/c2/complete-on/${epochToday}`)).toBe(true)
})

test('add, edit and delete (with confirm)', async ({ signedIn: page }) => {
  const s = store()
  const calls = await mockApi(page, s.routes)
  await page.goto('/checklist')
  await page.getByRole('button', { name: 'Add item' }).click()
  const dialog = page.getByRole('dialog', { name: 'New item' })
  await dialog.getByLabel('Title').fill('Write essay intro')
  await dialog.getByLabel('Est. minutes').fill('25')
  await dialog.getByRole('button', { name: 'High' }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('button', { name: /Write essay intro/ })).toBeVisible()
  expect(calls.find((c) => c.method === 'POST' && c.path === '/checklist')?.body).toMatchObject({ title: 'Write essay intro', estimated_minutes: 25, priority: 2, recurrence_days_mask: 0 })

  await page.getByRole('button', { name: /Lab report/ }).click()
  await page.getByRole('dialog', { name: 'Edit item' }).getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('dialog', { name: /Delete this item/ }).getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByRole('button', { name: /Lab report/ })).toHaveCount(0)
})

test('new repeating item that skips today asks "Include today?"', async ({ signedIn: page }) => {
  const s = store()
  const calls = await mockApi(page, s.routes)
  await page.goto('/checklist')
  await page.getByRole('button', { name: 'Add item' }).click()
  const dialog = page.getByRole('dialog', { name: 'New item' })
  await dialog.getByLabel('Title').fill('Piano')
  await dialog.getByRole('button', { name: 'Repeat' }).click()
  const tomorrow = new Intl.DateTimeFormat('en-AU', { weekday: 'long' }).format(new Date(Date.now() + 86_400_000))
  await dialog.getByRole('button', { name: tomorrow }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Yes, add today' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const posts = calls.filter((c) => c.method === 'POST' && c.path === '/checklist').map((c) => (c.body as { recurrence_days_mask: number }).recurrence_days_mask)
  expect(posts).toHaveLength(2)
  expect(posts[1]).toBe(0) // the extra one-off for today
})
