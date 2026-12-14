import { at, expect, mockApi, test } from './fixtures'

test('tool turns: pills, undo, proposal, chips; failed send restores text', async ({ signedIn: page }) => {
  let sends = 0
  const calls = await mockApi(page, {
    'GET /ai/chat/messages': () => [{ id: 'm1', role: 'assistant', content: 'Hi **there** — try `22:45`.', created_at: at(-1, 9) }],
    'POST /ai/chat/messages': (c, route) => {
      const { content } = c.body as { content: string }
      if (content === 'fail') return route.fulfill({ status: 429, json: { error: 'Daily AI limit reached' } })
      sends++
      return {
        user_message: { id: `u${sends}`, role: 'user', content, created_at: at(0, 9) },
        assistant_message: { id: `a${sends}`, role: 'assistant', content: sends === 1 ? 'Done. Which week?' : 'Last week: 6h 55m.', created_at: at(0, 9) },
        tool_invocations: sends === 1 ? [
          { id: 't1', name: 'read', status: 'ok', summary: 'Read 7 nights of sleep' },
          { id: 't2', name: 'add', status: 'ok', summary: 'Added "Buy notebook"', committed: true, committed_resource: { kind: 'checklist', id: 'ck9' } },
          { id: 't3', name: 'propose', status: 'proposed', summary: 'Proposed', proposed_event: { title: 'Study block', start_time: at(1, 14), end_time: at(1, 16), category: 'study', priority: 'high' } },
        ] : [],
        clarification_options: sends === 1 ? ['This week', 'Last week'] : null,
      }
    },
    'POST /calendar': (c) => ({ id: 'ev', ...(c.body as object) }),
    'DELETE /checklist/*': (_c, route) => route.fulfill({ status: 204, body: '' }),
  })
  await page.goto('/chat')
  await expect(page.locator('strong', { hasText: 'there' })).toBeVisible()

  await page.getByLabel('Message your coach…').fill('Add a notebook')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Read 7 nights of sleep')).toBeVisible()
  await page.getByRole('button', { name: 'Create' }).click()
  await expect(page.getByText('Added to your calendar')).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => calls.some((c) => c.method === 'DELETE' && c.path === '/checklist/ck9')).toBe(true)

  await page.getByRole('button', { name: 'Last week' }).click()
  await expect(page.getByText('Last week: 6h 55m.')).toBeVisible()

  await page.getByLabel('Message your coach…').fill('fail')
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByRole('alert')).toHaveText('Daily AI limit reached')
  await expect(page.getByLabel('Message your coach…')).toHaveValue('fail')
})
