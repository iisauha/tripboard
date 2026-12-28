import { expect, test } from '@playwright/test'
import { fake, flight, item, TRIP } from './fake.ts'

const stay = () => item({ kind: 'lodging', title: 'Harbor hotel', bags_time: '10:00:00', start_time: '15:00:00', end_day: '2030-06-04' })

test('tapping an icon crosses the event off, and tapping again brings it back', async ({ page }) => {
  const db = await fake(page, { items: [item({ title: 'Old fort', start_time: '12:00:00' })] })
  await page.goto(`trip/${TRIP}`)
  const tick = page.getByRole('checkbox', { name: 'Done: Old fort' })
  const row = page.locator('.stop', { hasText: 'Old fort' })
  const height = (await row.boundingBox())!.height
  await expect(row.locator('.redx')).toHaveCount(0)
  await tick.click()
  await expect(tick).toBeChecked()
  await expect(row.locator('.redx')).toBeVisible()
  await expect.poll(() => db.tables.items![0]!.crossed).toEqual(['event'])
  expect((await row.boundingBox())!.height).toBe(height)
  // The X sits on its icon, in line with the icons of rows that can't be crossed off.
  const [x, badge, add] = await Promise.all([row.locator('.redx'), row.locator('.badge'), page.locator('.page:not([inert]) .addtoday .badge')].map((l) => l.boundingBox()))
  expect(x).toEqual(badge)
  expect([badge!.x, badge!.width, badge!.height]).toEqual([add!.x, add!.width, add!.height])
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.reload()
  await expect(tick).toBeChecked()
  await tick.click()
  await expect(tick).not.toBeChecked()
  await expect.poll(() => db.tables.items![0]!.crossed).toEqual([])
  // The rest of the row still opens it.
  await page.getByRole('button', { name: 'Old fort' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

test('each row of a stay and a flight is crossed off by itself, even in quick succession', async ({ page }) => {
  const f = item({ kind: 'flight', title: 'JFK to LIS', day: '2030-06-02' })
  const db = await fake(page, { items: [stay(), f], flights: [flight(f.id)] })
  db.delay = 150
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: 'Monday, Jun 3', exact: true }).click()
  const tick = (name: string) => page.getByRole('checkbox', { name })
  await tick('Drop bags at Harbor hotel').click()
  await tick('Check in at Harbor hotel').click()
  await tick('Land in Lisbon').click()
  await expect.poll(() => db.tables.items!.map((i) => i.crossed)).toEqual([['bags', 'event'], ['land']])
  await page.getByRole('button', { name: 'Tuesday, Jun 4', exact: true }).click()
  await expect(tick('Check out of Harbor hotel')).not.toBeChecked()
})

test('a cross that could not be saved goes away and says so', async ({ page }) => {
  const db = await fake(page, { items: [item({ title: 'Old fort' })] })
  await page.goto(`trip/${TRIP}`)
  const tick = page.getByRole('checkbox', { name: 'Done: Old fort' })
  await expect(tick).toBeVisible()
  db.broken = true
  await tick.click()
  await expect(page.getByRole('alert')).toContainText("Couldn't save")
  await expect(tick).not.toBeChecked()
})

test('someone who can only look sees what is done but cannot change it', async ({ page }) => {
  await fake(page, { items: [item({ title: 'Old fort', crossed: ['event'] })] }, { role: 'viewer' })
  await page.goto(`trip/${TRIP}`)
  await expect(page.locator('.stop .redx')).toBeVisible()
  await expect(page.getByRole('checkbox')).toHaveCount(0)
})
