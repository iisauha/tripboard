import { expect, test } from '@playwright/test'
import { fake, flight, item, TRIP } from './fake.ts'

const row = (page: import('@playwright/test').Page, title: string) => page.locator('.timeline > li', { hasText: title })
const shade = (l: import('@playwright/test').Locator) => l.evaluate((e) => getComputedStyle(e).backgroundColor)
const WHITE = 'rgba(0, 0, 0, 0)'

test('an event is marked must-do or optional from its popup, and cleared again', async ({ page }) => {
  const db = await fake(page, { items: [item({ title: 'Old fort', start_time: '12:00:00' })] })
  await page.goto(`trip/${TRIP}`)
  const fort = row(page, 'Old fort')
  const height = (await fort.boundingBox())!.height
  expect(await shade(fort)).toBe(WHITE)
  await page.getByRole('button', { name: 'Old fort' }).click()
  const pick = page.getByRole('dialog').getByRole('combobox', { name: 'Must-do or optional' })
  const shades = new Set<string>()
  for (const [value, word] of [['must', 'Must-do'], ['optional', 'Optional']] as const) {
    await pick.selectOption(value)
    await expect.poll(() => db.tables.items![0]!.priority).toBe(value)
    // The word says the same as the color, for anyone who can't tell the colors apart.
    await expect(fort.locator('small')).toContainText(word)
    shades.add(await shade(fort))
    expect((await fort.boundingBox())!.height).toBe(height)
    await expect(pick).toBeEnabled()
  }
  expect(shades.size).toBe(2)
  expect(shades).not.toContain(WHITE)
  await pick.selectOption('')
  await expect.poll(() => db.tables.items![0]!.priority).toBe(null)
  await expect.poll(() => shade(fort)).toBe(WHITE)
  await expect(fort.locator('small')).toHaveCount(0)
})

test('every row of a marked stay and flight has its color, and other rows stay white', async ({ page }) => {
  const f = item({ kind: 'flight', title: 'JFK to LIS', day: '2030-06-02', priority: 'must' })
  await fake(page, { flights: [flight(f.id)], items: [f, item({ title: 'Old fort' }),
    item({ kind: 'lodging', title: 'Harbor hotel', bags_time: '10:00:00', start_time: '15:00:00', end_day: '2030-06-04', priority: 'optional', address: 'Harbor road 3' })] })
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: 'Monday, Jun 3', exact: true }).click()
  await expect(row(page, 'Land in Lisbon')).toHaveAttribute('data-priority', 'must')
  await expect(row(page, 'Drop bags at Harbor hotel')).toHaveAttribute('data-priority', 'optional')
  await expect(row(page, 'Check in at Harbor hotel')).toHaveAttribute('data-priority', 'optional')
  await expect(row(page, 'Old fort')).not.toHaveAttribute('data-priority')
  await page.getByRole('button', { name: /Land in Lisbon/ }).click()
  await expect(page.getByRole('combobox', { name: 'Must-do or optional' })).toHaveValue('must')
})

test('words stay readable on both colors', async ({ page }) => {
  await fake(page, { items: ['must', 'optional'].map((priority, n) => item({ title: `Stop ${n}`, start_time: '12:00:00', address: 'Harbor road 3', priority })) })
  await page.goto(`trip/${TRIP}`)
  await expect(row(page, 'Stop 1')).toBeVisible()
  const worst = await page.locator('.timeline > li[data-priority]').evaluateAll((rows) => Math.min(...rows.flatMap((li) => {
    const light = (c: string) => { const [r, g, b] = c.match(/[\d.]+/g)!.map((v) => Number(v) / 255).map((v) => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)); return .2126 * r! + .7152 * g! + .0722 * b! }
    const back = light(getComputedStyle(li).backgroundColor)
    return [...li.querySelectorAll('.name, small, .priorityword, .when')].map((e) => (back + .05) / (light(getComputedStyle(e).color) + .05))
  })))
  expect(worst).toBeGreaterThanOrEqual(4.5)
})

test('a mark that could not be saved goes away and says so', async ({ page }) => {
  const db = await fake(page, { items: [item({ title: 'Old fort' })] })
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: 'Old fort' }).click()
  const pick = page.getByRole('combobox', { name: 'Must-do or optional' })
  await expect(pick).toBeVisible()
  db.broken = true
  await pick.selectOption('must')
  await expect(page.getByRole('alert')).toContainText("Couldn't save")
  await expect(pick).toHaveValue('')
})

test('someone who can only look sees the mark but cannot change it', async ({ page }) => {
  await fake(page, { items: [item({ title: 'Old fort', priority: 'must' })] }, { role: 'viewer' })
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: /Old fort/ }).click()
  await expect(page.getByRole('dialog').getByText('Must-do', { exact: true })).toBeVisible()
  await expect(page.getByRole('combobox')).toHaveCount(0)
})
