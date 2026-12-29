import { expect, test, type Page } from '@playwright/test'
import { fake, flight, FRIEND, item, ME, TRIP } from './fake.ts'

const group = (over = {}) => ({ id: 'g', trip_id: TRIP, title: 'Dinner by the harbor', day: '2030-06-03', start_time: '19:00:00', chosen_item_id: null, ...over })
const dinner = (over = {}) => item({ kind: 'food', title: 'Dinner by the harbor', start_time: '19:00:00', end_time: '21:00:00', reserved_time: '19:00:00', status: 'booked', option_group_id: 'g', cost_per_person: 40, currency: 'EUR', lat: 41.4, lng: 2.17, ...over })
const tapas = (over = {}) => item({ kind: 'food', title: 'Tapas around the corner', day: null, option_group_id: 'g', backup_reason: "If it's full", ...over })
const row = (page: Page, name: string) => page.locator('.itinerary .timeline').getByRole('button', { name })
const sheet = (page: Page) => page.getByRole('dialog')
const top = (page: Page) => page.getByRole('dialog').last()

test('a booked dinner warns, swaps, and swaps back', async ({ page }) => {
  const [a, b] = [dinner(), tapas()]
  const f = item({ kind: 'flight', title: 'JFK to LIS', start_time: '02:00:00' })
  const db = await fake(page, {
    items: [a, b, tapas({ title: 'Pizza to go', backup_reason: 'If tired' }), f, item({ title: 'Evening walk', start_time: '22:00:00' })], flights: [flight(f.id)],
    option_groups: [group({ chosen_item_id: a.id })],
    documents: [{ id: 'd', trip_id: TRIP, item_id: a.id, kind: 'note', title: 'Table by the window', visibility: 'shared', body: 'Table by the window', created_by: ME, created_at: '2030-01-01T00:00:00Z' }],
  })
  await page.goto(`trip/${TRIP}`)
  await expect(row(page, 'Dinner by the harbor')).toBeVisible()
  await expect(row(page, 'Tapas')).toHaveCount(0)
  const heights = await page.locator('.itinerary .timeline button').evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().height)))
  expect(new Set(heights).size, 'rows keep one height').toBe(1)

  await page.getByRole('button', { name: 'Monday, Jun 3', exact: true }).click() // it opens on the flight's day
  await row(page, 'Dinner by the harbor').click()
  await sheet(page).getByRole('button', { name: 'Backups: Tapas' }).click()
  await expect(top(page)).toContainText("If it's full")
  await page.getByRole('button', { name: 'Use Tapas' }).click()
  await expect(page.getByRole('alert')).toContainText('Dinner by the harbor is booked for 7:00 PM. Swapping doesn\'t cancel bookings.')
  expect(b.day).toBeNull()
  await page.getByRole('button', { name: 'Swap anyway' }).click()
  await expect(sheet(page)).toHaveCount(1)
  await expect(sheet(page).getByRole('heading', { level: 2 })).toHaveText('Tapas around the corner')
  await expect(sheet(page).getByRole('button', { name: 'Notes Add', exact: true })).toBeVisible()
  expect(db.tables.items!.filter((i) => i.option_group_id === 'g' && i.day).map((i) => i.title)).toEqual(['Tapas around the corner'])

  // The new one has no booking, so going back takes a single tap.
  await sheet(page).getByRole('button', { name: 'Backups:' }).click()
  await expect(top(page)).toContainText('Booked for 7:00 PM')
  await page.getByRole('button', { name: 'Use Dinner by the harbor' }).click()
  await expect(sheet(page)).toHaveCount(1)
  await expect(sheet(page).getByRole('heading', { level: 2 })).toHaveText('Dinner by the harbor')
  await expect(sheet(page).getByRole('button', { name: 'Notes', exact: true })).toBeVisible()
  await sheet(page).getByRole('button', { name: 'Close' }).click()
  await expect(row(page, 'Dinner by the harbor')).toBeVisible()
  await expect(row(page, 'Fly to')).toHaveCount(1)
})

test('a booking kept only under Bookings still warns', async ({ page }) => {
  const a = dinner({ status: 'idea', reserved_time: null })
  await fake(page, { items: [a, tapas()], option_groups: [group({ chosen_item_id: a.id })], reservations: [{ id: 'r', item_id: a.id, traveler_id: ME, visibility: 'private' }] })
  await page.goto(`trip/${TRIP}`)
  await row(page, 'Dinner by the harbor').click()
  await page.getByRole('button', { name: 'Backup: Tapas' }).click()
  await page.getByRole('button', { name: 'Use Tapas' }).click()
  await expect(page.getByRole('alert')).toContainText('has a booking')
  await page.getByRole('button', { name: "Don't swap" }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('a ticket kept as a file warns, a note does not', async ({ page }) => {
  const [a, b] = [dinner({ status: 'idea', reserved_time: null }), tapas()]
  const doc = (over: object) => ({ id: 'd', trip_id: TRIP, item_id: a.id, kind: 'file', title: 'dinner.pdf', mime_type: 'application/pdf', visibility: 'shared', path: 'x', created_by: ME, created_at: '2030-01-01T00:00:00Z', ...over })
  await fake(page, { items: [a, b], option_groups: [group({ chosen_item_id: a.id })], documents: [doc({}), doc({ id: 'n', item_id: b.id, kind: 'note', body: 'x' })] })
  await page.goto(`trip/${TRIP}`)
  await row(page, 'Dinner by the harbor').click()
  await page.getByRole('button', { name: 'Backup: Tapas' }).click()
  await page.getByRole('button', { name: 'Use Tapas' }).click()
  await expect(page.getByRole('alert')).toContainText('has a file attached')
  await page.getByRole('button', { name: 'Swap anyway' }).click()
  await page.getByRole('button', { name: 'Backup: Dinner' }).click()
  await page.getByRole('button', { name: 'Use Dinner by the harbor' }).click()
  await expect(sheet(page)).toHaveCount(1)
  await expect(sheet(page).getByRole('heading', { level: 2 })).toHaveText('Dinner by the harbor')
})

test('adding a backup, new or saved', async ({ page }) => {
  const db = await fake(page, { items: [dinner({ option_group_id: null }), item({ title: 'Noodle bar', kind: 'food', day: null }), item({ title: 'Museum', plan: 'B' })] })
  await page.goto(`trip/${TRIP}`)
  await row(page, 'Dinner by the harbor').click()
  await page.getByRole('button', { name: 'Add backup' }).click()
  await top(page).getByRole('button', { name: 'Add backup' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Bakery')
  await page.getByRole('button', { name: 'Just use “Bakery”' }).click()
  await page.getByLabel('Use it').selectOption("If we're tired")
  await page.getByRole('button', { name: 'Save backup' }).click()
  await expect(page.getByRole('button', { name: 'Use Bakery' })).toBeVisible()
  await top(page).getByRole('button', { name: 'Add backup' }).click()
  await page.getByLabel('Or a saved place').selectOption({ label: 'Noodle bar' })
  await page.getByRole('button', { name: 'Save backup' }).click()
  await expect(page.getByRole('button', { name: 'Use Noodle bar' })).toBeVisible()
  await top(page).getByRole('button', { name: 'Close' }).click()
  await sheet(page).getByRole('button', { name: 'Close' }).click()

  // A Plan B from before becomes a backup once it has an event.
  await row(page, 'Museum').click()
  await page.getByLabel('Make it a backup for').selectOption({ label: 'Dinner by the harbor' })
  await expect(row(page, 'Museum')).toHaveCount(0)
  await row(page, 'Dinner by the harbor').click()
  await expect(sheet(page).getByRole('button', { name: /Backups: .*Museum/ })).toBeVisible()
  expect(db.tables.items!.find((i) => i.title === 'Bakery')).toMatchObject({ backup_reason: "If we're tired", kind: 'food', day: null })
})

test('a saved choice nobody made waits under Extras', async ({ page }) => {
  const a = tapas({ title: 'One' })
  const db = await fake(page, { items: [a, tapas({ title: 'Two' })], option_groups: [group({ title: 'First night' })], option_votes: [{ trip_id: TRIP, item_id: a.id, user_id: FRIEND }] })
  await page.goto(`trip/${TRIP}`)
  await page.locator('.extras summary').filter({ hasText: 'Extras' }).click()
  await page.getByRole('button', { name: 'One or Two' }).click()
  await expect(sheet(page)).toContainText('Sam Sample')
  await page.getByRole('button', { name: 'Vote for Two' }).click()
  await expect.poll(() => db.tables.option_votes!.length).toBe(2)
  await page.getByRole('button', { name: 'Pick Two' }).click()
  await expect(row(page, 'Two')).toBeVisible()
  await expect(page.locator('.extras summary').filter({ hasText: 'Extras' })).toHaveText('Extras')
})

test('backups of a deleted event wait under their own names', async ({ page }) => {
  const a = dinner({ status: 'idea', reserved_time: null })
  const db = await fake(page, { items: [a, tapas(), tapas({ title: 'Pizza to go' })], option_groups: [group({ chosen_item_id: a.id })] })
  await page.goto(`trip/${TRIP}`)
  await row(page, 'Dinner by the harbor').click()
  await sheet(page).getByRole('button', { name: 'Delete' }).click()
  await sheet(page).getByRole('button', { name: 'Sure?' }).click()
  await page.locator('.extras summary').filter({ hasText: 'Extras' }).click()
  await expect(page.getByRole('button', { name: 'Tapas around the corner or Pizza to go' })).toBeVisible()
  await expect(page.getByText('Dinner by the harbor')).toHaveCount(0)
  db.tables.option_groups![0]!.chosen_item_id = null // the database clears this by itself
  await page.getByRole('button', { name: 'Tapas around the corner or Pizza to go' }).click()
  await page.getByRole('button', { name: 'Pick Pizza to go' }).click()
  await expect(row(page, 'Pizza to go')).toContainText('7:00 PM')
  await expect(page.locator('.extras summary').filter({ hasText: 'Extras' })).toHaveText('Extras')
})

test('a viewer sees backups but cannot swap', async ({ page }) => {
  const a = dinner()
  await fake(page, { items: [a, tapas()], option_groups: [group({ chosen_item_id: a.id })] }, { role: 'viewer' })
  await page.goto(`trip/${TRIP}`)
  await row(page, 'Dinner by the harbor').click()
  await page.getByRole('button', { name: 'Backup: Tapas' }).click()
  await expect(top(page)).toContainText('Tapas around the corner')
  await expect(page.getByRole('button', { name: 'Plan B from here' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Use/ })).toHaveCount(0)
})
