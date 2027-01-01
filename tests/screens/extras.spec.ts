import { expect, test, type Page } from '@playwright/test'
import { fake, item, TRIP } from './fake.ts'

const extras = (page: Page) => page.locator('.extras details').filter({ hasText: 'Extras' })
const sheet = (page: Page) => page.getByRole('dialog')
const cities = [['Porto', '2030-06-03', '2030-06-04'], ['Lisbon', '2030-06-05', '2030-06-06']].map(([name, arrive_on, leave_on], position) =>
  ({ id: name, trip_id: TRIP, name, position, time_zone: 'Europe/Lisbon', arrive_on, leave_on }))

test('extras each have their own directions from here, and stay off the day', async ({ page }) => {
  await fake(page, { items: [
    item({ title: 'Breakfast', address: '1 Hill Road, Porto', lat: 41.1, lng: -8.6 }), item({ title: 'Market', address: '9 Hill Road, Porto', lat: 41.12, lng: -8.62 }),
    item({ title: 'A lookout with a rather long name above the river', address: '5 Example Street, 4000 Porto, Portugal', day: null, lat: 41.14, lng: -8.61 }),
    item({ title: 'Try the custard tarts', kind: 'food', day: null })] })
  await page.goto(`trip/${TRIP}`)
  await expect(page.locator('.page:not([inert]) .routerow')).toContainText('2 stops')
  await extras(page).locator('summary').click()
  await expect(extras(page).locator('.extra')).toHaveCount(2)
  const links = extras(page).getByRole('link')
  await expect(links).toHaveCount(1) // nothing to go to without a place
  const url = new URL((await links.getAttribute('href'))!)
  expect(url.searchParams.get('destination')).toContain('5 Example Street')
  expect(url.searchParams.has('origin')).toBe(false)
  await expect(page.locator('.timeline').getByText('lookout')).toHaveCount(0)
  // Saved before extras had a day, so they wait under every day and say so.
  await expect(extras(page).locator('.extra').first()).toContainText('Any day · 5 Example Street')
  await page.locator('.days').getByRole('button', { name: 'Tuesday, Jun 4' }).click()
  await expect(extras(page).locator('.extra')).toHaveCount(2)
})

test('an extra belongs to the day it was added on, then moves onto the itinerary', async ({ page }) => {
  const db = await fake(page, { trip_cities: cities })
  await page.goto(`trip/${TRIP}`)
  await page.locator('.days').getByRole('button', { name: 'Tuesday, Jun 4' }).click()
  await extras(page).locator('summary').click()
  await extras(page).getByRole('button', { name: 'Add to Extras' }).click()
  await expect(sheet(page).getByRole('listitem')).toHaveText(['Activity', 'Food'])
  await sheet(page).getByRole('button', { name: 'Food' }).click()
  await sheet(page).getByRole('textbox').fill('Corner bakery')
  await sheet(page).getByRole('button', { name: /^Use / }).first().click()
  await expect(sheet(page).getByLabel('Day')).toHaveValue('')
  await expect(sheet(page).getByLabel('Extra for')).toHaveValue('2030-06-04')
  await sheet(page).getByRole('button', { name: 'Add food' }).click()
  await expect(extras(page).locator('.extra')).toContainText('Corner bakery')
  expect(db.tables.items).toMatchObject([{ kind: 'food', day: null, extra_day: '2030-06-04' }])
  await page.locator('.days').getByRole('button', { name: 'Wednesday, Jun 5' }).click()
  await expect(extras(page).locator('.extra')).toHaveCount(0)
  await page.locator('.days').getByRole('button', { name: 'Tuesday, Jun 4' }).click()

  await extras(page).getByRole('button', { name: /^Corner bakery/ }).click()
  await expect(sheet(page)).toContainText('Extra for Tue, Jun 4')
  await sheet(page).getByRole('button', { name: 'Edit' }).click()
  await sheet(page).getByLabel('Day').selectOption('2030-06-04')
  await sheet(page).getByRole('button', { name: 'Save' }).click()
  await expect(extras(page).locator('.extra')).toHaveCount(0)
  expect(db.tables.items![0]).toMatchObject({ day: '2030-06-04', extra_day: null })
  // Taken off the itinerary again, it stays with its day.
  await page.locator('.timeline').getByRole('button', { name: /^Corner bakery/ }).click()
  await sheet(page).getByRole('button', { name: 'Edit' }).click()
  await sheet(page).getByLabel('Day').selectOption('')
  await sheet(page).getByRole('button', { name: 'Save' }).click()
  await expect(extras(page).locator('.extra')).toHaveCount(1)
  expect(db.tables.items![0]).toMatchObject({ day: null, extra_day: '2030-06-04' })
})

test('an extra whose day left the trip is not lost', async ({ page }) => {
  await fake(page, { items: [item({ title: 'Lookout', day: null, extra_day: '2030-07-20' }), item({ title: 'Gallery', day: null, extra_day: '2030-06-05' })] })
  await page.goto(`trip/${TRIP}`)
  await extras(page).locator('summary').click()
  await expect(extras(page).locator('.extra')).toHaveText(/^LookoutAny day/)
})

test('a viewer sees extras but cannot add, and sees nothing when there are none', async ({ page }) => {
  const db = await fake(page, { items: [item({ title: 'Lookout', day: null })] }, { role: 'viewer' })
  await page.goto(`trip/${TRIP}`)
  await extras(page).locator('summary').click()
  await expect(extras(page).locator('.extra')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Add to Extras' })).toHaveCount(0)
  db.tables.items = []
  await page.reload()
  await expect(page.locator('.itinerary')).toBeVisible()
  await expect(extras(page)).toHaveCount(0)
})
