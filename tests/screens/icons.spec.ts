import { expect, test } from '@playwright/test'
import { fake, item, TRIP } from './fake.ts'

const shape = (l: import('@playwright/test').Locator) => l.locator('.badge path').getAttribute('d')
const color = (l: import('@playwright/test').Locator) => l.locator('.badge').evaluate((e) => getComputedStyle(e).color)

test('an event gets another icon from its popup, keeps its color, and can go back', async ({ page }) => {
  const db = await fake(page, { items: [item({ title: 'Corner bakery', kind: 'food', start_time: '09:00:00' }), item({ title: 'Old fort', start_time: '12:00:00' })] })
  await page.goto(`trip/${TRIP}`)
  const row = page.locator('.timeline > li', { hasText: 'Corner bakery' })
  const [before, orange] = [await shape(row), await color(row)]
  await page.getByRole('button', { name: 'Corner bakery' }).click()
  const change = page.getByRole('button', { name: 'Change icon' })
  // Nothing at the top is picked out by itself when the popup opens.
  await expect(change).not.toBeFocused()
  await change.click()
  const sheet = page.getByRole('dialog', { name: 'Choose icon' })
  await expect(sheet.getByRole('button', { name: 'Fork and knife' })).toHaveAttribute('aria-pressed', 'true')
  await expect(sheet.locator('.iconchoices button')).toHaveCount(20)
  await sheet.getByRole('button', { name: 'Croissant' }).click()
  await expect(sheet).toHaveCount(0)
  expect(db.tables.items![0]!.icon).toBe('croissant')
  expect(await shape(row)).not.toBe(before)
  expect(await shape(change)).toBe(await shape(row))
  expect(await color(row)).toBe(orange)

  await change.click()
  await sheet.getByRole('button', { name: 'Fork and knife' }).click()
  await expect(sheet).toHaveCount(0)
  expect(db.tables.items![0]!.icon).toBe(null)
  expect(await shape(row)).toBe(before)
})

test('the icon in the itinerary still crosses the event off', async ({ page }) => {
  const db = await fake(page, { items: [item({ title: 'Old fort', icon: 'castle' })] })
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('checkbox', { name: 'Done: Old fort' }).click()
  await expect.poll(() => db.tables.items![0]!.crossed).toEqual(['event'])
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('every icon to pick is centered and easy to tap, and they all fit', async ({ page }) => {
  await fake(page, { items: [item({ title: 'Corner bakery', kind: 'food' }), item({ title: 'Old fort' })] })
  await page.goto(`trip/${TRIP}`)
  for (const [width, height] of [[320, 568], [375, 647], [440, 894]] as const) for (const title of ['Corner bakery', 'Old fort']) {
    await page.setViewportSize({ width, height })
    await page.getByRole('button', { name: title, exact: true }).click()
    await page.getByRole('button', { name: 'Change icon' }).click()
    const sheet = page.getByRole('dialog', { name: 'Choose icon' })
    const seen = await sheet.evaluate((e) => ({ over: e.scrollHeight - e.clientHeight, share: e.clientHeight / innerHeight,
      buttons: [...e.querySelectorAll('.iconchoices button')].map((b) => {
        const [out, inside] = [b.querySelector('.badge')!.getBoundingClientRect(), b.querySelector('path')!.getBoundingClientRect()]
        const tap = b.getBoundingClientRect()
        return { name: b.ariaLabel, off: Math.max(Math.abs(out.left + out.right - inside.left - inside.right), Math.abs(out.top + out.bottom - inside.top - inside.bottom)) / 2, size: Math.min(tap.width, tap.height) }
      }) }))
    expect(seen.over).toBeLessThanOrEqual(0)
    expect(seen.share).toBeLessThanOrEqual(.751)
    expect(seen.buttons.filter((b) => b.off > .5 || b.size < 44), `${title} at ${width}`).toEqual([])
    await sheet.getByRole('button', { name: 'Close' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
})

test('an icon that could not be saved goes back and says so', async ({ page }) => {
  const db = await fake(page, { items: [item({ title: 'Old fort' })] })
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: 'Old fort', exact: true }).click()
  await page.getByRole('button', { name: 'Change icon' }).click()
  await expect(page.getByRole('button', { name: 'Castle' })).toBeVisible()
  db.broken = true
  await page.getByRole('button', { name: 'Castle' }).click()
  await expect(page.getByRole('alert')).toContainText("Couldn't save")
  await expect(page.getByRole('button', { name: 'Map', exact: true }).and(page.locator('[aria-pressed=true]'))).toBeVisible()
})

test('someone who can only look sees the icon but cannot change it', async ({ page }) => {
  await fake(page, { items: [item({ title: 'Old fort', icon: 'castle' })] }, { role: 'viewer' })
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: /Old fort/ }).click()
  await expect(page.getByRole('dialog').locator('header .badge.activity')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Change icon' })).toHaveCount(0)
})

test('something kept in Extras shows its picked icon too', async ({ page }) => {
  await fake(page, { items: [item({ title: 'Old fort', day: null, icon: 'castle' }), item({ title: 'Side street', day: null })] })
  await page.goto(`trip/${TRIP}`)
  const [fort, street] = ['Old fort', 'Side street'].map((t) => page.locator('li.extra', { hasText: t }))
  await expect(fort!).toHaveCount(1)
  expect(await shape(fort!)).not.toBe(await shape(street!))
})
