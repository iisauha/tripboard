import { expect, test, type Page } from '@playwright/test'
import { fake, item, TRIP } from './fake.ts'

const row = (page: Page, name: string | RegExp) => page.locator('.itinerary .timeline').getByRole('button', { name }).and(page.locator('.stophead'))
const top = (page: Page) => page.getByRole('dialog').last()
const day = (page: Page) => page.locator('.page:not([inert]) .timeline .stophead .name > span:first-child').allTextContents()
const plans = () => [
  item({ title: 'Breakfast at the bakery', kind: 'food', start_time: '09:00:00', lat: 41.4, lng: 2.17 }),
  item({ title: 'Tower with a long view over the river', start_time: '10:30:00', reserved_time: '10:30:00', status: 'booked', cost_per_person: 20, currency: 'USD', lat: 41.41, lng: 2.18 }),
  item({ title: 'Lunch at the market', kind: 'food', start_time: '13:00:00', lat: 41.42, lng: 2.19 }),
  item({ title: 'Dinner by the harbor', kind: 'food', start_time: '20:00:00', lat: 41.43, lng: 2.2 }),
]
const fork = (over = {}) => ({ id: 'f', trip_id: TRIP, day: '2030-06-03', position: 630, reason: 'If it rains', plan: 'A', created_at: '1', ...over })

test('a plan B for part of a day, on and back off', async ({ page }) => {
  const db = await fake(page, { items: plans() })
  await page.goto(`trip/${TRIP}`)
  await row(page, /Tower/).click()
  await page.getByRole('button', { name: 'Add backup' }).click()
  await page.getByRole('button', { name: 'Plan B from here' }).click()
  await expect(top(page)).toContainText('Instead of Tower with a long view over the river, Lunch at the market, Dinner by the harbor.')
  await page.getByLabel('Until').selectOption('Dinner by the harbor')
  await expect(top(page)).toContainText('Instead of Tower with a long view over the river, Lunch at the market.')
  await page.getByLabel('Use it').selectOption('If it rains')
  await page.getByRole('button', { name: 'Start plan B' }).click()

  for (const [title, time] of [['Museum of tiles', '11:00'], ['Riverside cafe', '14:00']] as const) {
    await page.getByRole('button', { name: 'Add to plan B' }).click()
    await page.getByRole('button', { name: 'Activity' }).last().click()
    await page.getByLabel('Name', { exact: true }).fill(title)
    await page.getByRole('button', { name: `Just use “${title}”` }).click()
    await page.getByLabel('Time', { exact: true }).fill(time)
    await page.getByRole('button', { name: 'Add activity' }).last().click()
    await expect(top(page)).toContainText(title)
  }
  expect(await day(page), 'looking and planning change nothing on the day').toEqual(['Breakfast at the bakery', 'Plan B if it rains', 'Tower with a long view over the river', 'Lunch at the market', 'Dinner by the harbor'])

  await page.getByRole('button', { name: 'Switch to plan B' }).click()
  await expect(page.getByRole('alert')).toContainText("Tower with a long view over the river is booked for 10:30 AM. Switching doesn't cancel bookings.")
  await page.getByRole('button', { name: 'Switch anyway' }).click()
  await expect(row(page, 'Museum of tiles')).toBeVisible()
  expect(await day(page)).toEqual(['Breakfast at the bakery', 'Plan B is on', 'Museum of tiles', 'Riverside cafe', 'Dinner by the harbor'])

  await row(page, 'Plan B is on').click()
  await page.getByRole('button', { name: 'Switch to plan A' }).click()
  await expect(row(page, /Tower/)).toBeVisible()
  expect(db.tables.items!.find((i) => /Tower/.test(i.title as string))).toMatchObject({ status: 'booked', reserved_time: '10:30:00', start_time: '10:30:00' })
})

test('starting a plan B stays on the trip, however long the history', async ({ page }) => {
  await fake(page, { items: plans(), forks: [] })
  // The same trip opened before leaves pages behind that a step too far back would land on.
  for (const to of ['', `trip/${TRIP}`, '', `trip/${TRIP}`]) await page.goto(to)
  await page.evaluate(() => { (window as { stayed?: boolean }).stayed = true })
  await page.route(/\/forks/, async (route) => { await new Promise((done) => setTimeout(done, 400)); await route.fallback() })
  await row(page, /Tower/).click()
  await page.getByRole('button', { name: 'Add backup' }).click()
  await page.getByRole('button', { name: 'Plan B from here' }).click()
  await page.getByRole('button', { name: 'Start plan B' }).click()
  await expect(page.getByRole('button', { name: 'Add to plan B' })).toBeVisible()
  await page.waitForTimeout(600)
  await expect(page.getByRole('button', { name: 'Add to plan B' })).toBeVisible()
  expect(await page.evaluate(() => (window as { stayed?: boolean }).stayed), 'the page was never left').toBe(true)
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(TRIP))
})

test('the route follows the plan that is on', async ({ page }) => {
  const [a, b, c, d] = plans()
  await fake(page, { forks: [fork()], items: [a!, { ...b!, fork_id: 'f', fork_branch: 'A' }, { ...c!, fork_id: 'f', fork_branch: 'B', plan: 'B' }, d!] })
  await page.goto(`trip/${TRIP}`)
  const through = async () => new URL((await page.getByRole('link', { name: 'Open Whole day route' }).getAttribute('href'))!).searchParams.get('waypoints')
  await expect.poll(through).toBe('41.41,2.18')
  await row(page, 'Plan B if it rains').click()
  await page.getByRole('button', { name: 'Switch to plan B' }).click()
  await page.getByRole('button', { name: 'Switch anyway' }).click()
  await expect.poll(through).toBe('41.42,2.19')
  await expect(page.getByText('Plan B is on')).toBeVisible()
})

test('removing a fork keeps every event', async ({ page }) => {
  const [a, b, c, d] = plans()
  const db = await fake(page, { forks: [fork({ plan: 'B' })], items: [a!, { ...b!, fork_id: 'f', fork_branch: 'A', plan: 'B' }, { ...c!, fork_id: 'f', fork_branch: 'B' }, d!] })
  await page.goto(`trip/${TRIP}`)
  await expect(row(page, /Tower/)).toHaveCount(0)
  await row(page, 'Plan B is on').click()
  await page.getByRole('button', { name: 'Remove' }).click()
  await page.getByRole('button', { name: 'Keep only plan B?' }).click()
  await expect(row(page, 'Plan B is on')).toHaveCount(0)
  await expect(row(page, 'Lunch at the market')).toBeVisible()
  await expect(page.locator('.extras summary').filter({ hasText: 'Extras' })).toHaveText('Extras1')
  expect(db.tables.items!.length).toBe(4)
})

test('a viewer can look at both plans but not switch', async ({ page }) => {
  const [a, b, c, d] = plans()
  await fake(page, { forks: [fork()], items: [a!, { ...b!, fork_id: 'f', fork_branch: 'A' }, { ...c!, fork_id: 'f', fork_branch: 'B', plan: 'B' }, d!] }, { role: 'viewer' })
  await page.goto(`trip/${TRIP}`)
  await row(page, 'Plan B if it rains').click()
  await expect(top(page)).toContainText('Lunch at the market')
  await top(page).getByRole('button', { name: 'Plan A' }).click()
  await expect(top(page)).toContainText('Tower')
  await expect(page.getByRole('button', { name: /Switch to|Remove|Add to plan/ })).toHaveCount(0)
})

for (const width of [320, 375, 393, 430]) test(`plan B sheets fit an iPhone ${width} wide`, async ({ page }) => {
  await page.setViewportSize({ width, height: width === 320 ? 568 : 812 })
  const [a, b, c, d] = plans()
  await fake(page, { forks: [fork({ reason: 'If the line is longer than an hour or so' })], option_groups: [{ id: 'g', trip_id: TRIP, title: 'x', day: '2030-06-03', start_time: null, chosen_item_id: a!.id }],
    items: [{ ...a!, option_group_id: 'g' }, item({ title: 'A second bakery with quite a long name', kind: 'food', day: null, option_group_id: 'g', backup_reason: "If it's full" }), { ...b!, fork_id: 'f', fork_branch: 'A' }, { ...c!, fork_id: 'f', fork_branch: 'B', plan: 'B' }, d!] })
  await page.goto(`trip/${TRIP}`)
  const fits = async (what: string) => {
    await expect(top(page)).toBeVisible()
    await page.waitForTimeout(400)
    const box = await top(page).evaluate((e) => ({ tall: e.getBoundingClientRect().height / innerHeight, spill: [...e.querySelectorAll('*')].filter((x) => { const r = x.getBoundingClientRect(); return r.width && (r.right > innerWidth + 0.5 || r.left < -0.5) }).length }))
    expect(box.tall, `${what} height`).toBeLessThanOrEqual(0.76)
    expect(box.spill, `${what} width`).toBe(0)
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${what}-${width}.png` })
  }
  if (process.env.SHOTS) { await row(page, 'Breakfast').evaluate((e) => window.scrollBy({ top: e.getBoundingClientRect().top - 220, behavior: 'instant' })); await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOTS}/day-${width}.png` }) }
  await row(page, /Plan B/).click()
  await fits('fork')
  await top(page).getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await row(page, 'Breakfast').click()
  await page.getByRole('button', { name: 'Backup: A second' }).click()
  await fits('backups')
  await top(page).getByRole('button', { name: 'Add backup' }).click()
  await fits('add')
  await top(page).getByRole('button', { name: 'Close' }).click()
  await top(page).getByRole('button', { name: 'Plan B from here' }).click()
  await expect(top(page), 'it stops where another fork starts').toContainText('Instead of Breakfast at the bakery.')
  await fits('new')
})
