import { expect, test, type Page } from '@playwright/test'
import { fake, item, ME, TRIP } from './fake.ts'

const day = () => [
  item({ title: 'Old palace', start_time: '12:00:00', end_time: '15:00:00' }),
  item({ title: 'River park', start_time: '15:30:00', end_time: '16:30:00' }),
  item({ title: 'Corner table', kind: 'food', start_time: '18:00:00' }),
  item({ title: 'Rooftop', start_time: '21:00:00' }),
]
const open = async (page: Page) => {
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: /^Old palace/ }).click()
  await page.getByRole('button', { name: 'Running late or early?' }).click()
  return page.getByRole('dialog', { name: 'Running late or early' })
}
const times = (db: Awaited<ReturnType<typeof fake>>) => db.tables.items!.map((i) => String(i.start_time).slice(0, 5))

test('staying longer shows what moves, saves it, and can be undone after crossing it off', async ({ page }) => {
  const db = await fake(page, { items: day() })
  const sheet = await open(page)
  const save = sheet.getByRole('button', { name: 'Save new times' })
  await expect(save).toBeDisabled()
  await sheet.getByLabel('Ended').fill('16:00')
  const rows = sheet.getByRole('list', { name: 'Later that day' }).getByRole('listitem')
  await expect(rows).toHaveText([/River park.*Was 3:30.*4:30/, /Corner table.*Keeps its time.*6:00/])
  await expect(sheet.getByText('Everything after that stays the same.')).toBeVisible()
  expect(times(db)).toEqual(['12:00', '15:30', '18:00', '21:00']) // nothing is saved yet
  await save.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(times(db)).toEqual(['12:00', '16:30', '18:00', '21:00'])
  expect(db.tables.items![0]!.end_time).toBe('16:00:00')
  await page.getByRole('checkbox', { name: 'Done: Old palace' }).click()
  await expect.poll(() => db.tables.items![0]!.crossed).toEqual(['event'])
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('New times saved')).toHaveCount(0)
  expect(times(db)).toEqual(['12:00', '15:30', '18:00', '21:00'])
  expect(db.tables.items![0]).toMatchObject({ end_time: '15:00:00', crossed: ['event'] })
})

test('a clash is said in words, and letting the time go moves it and is remembered', async ({ page }) => {
  const db = await fake(page, { items: day() })
  const sheet = await open(page)
  await sheet.getByLabel('Ended').fill('17:00')
  await expect(sheet.getByText("You'd be 30 min late")).toBeVisible()
  const lock = sheet.getByRole('button', { name: /^Keep Corner table/ })
  await expect(lock).toHaveAttribute('aria-pressed', 'true')
  await lock.click()
  await expect(sheet.getByText("You'd be 30 min late")).toHaveCount(0)
  await sheet.getByRole('button', { name: 'Save new times' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(times(db)).toEqual(['12:00', '17:30', '20:00', '23:00'])
  expect(db.tables.items!.map((i) => i.time_fixed)).toEqual([undefined, undefined, false, undefined])
})

test('only this one leaves the rest alone, and a late start takes the end along', async ({ page }) => {
  const db = await fake(page, { items: day() })
  const sheet = await open(page)
  await sheet.getByLabel('Started').fill('12:30')
  await expect(sheet.getByLabel('Ended')).toHaveValue('15:30')
  await sheet.getByRole('button', { name: 'Only this one' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(times(db)).toEqual(['12:30', '15:30', '18:00', '21:00'])
})

test('nothing is saved when someone else changed the day first', async ({ page }) => {
  const db = await fake(page, { items: day() })
  const sheet = await open(page)
  await sheet.getByLabel('Ended').fill('16:00')
  db.tables.items![1]!.updated_at = 'changed'
  await sheet.getByRole('button', { name: 'Save new times' }).click()
  await expect(sheet.getByRole('alert')).toContainText('someone else')
  expect(db.tables.items![0]!.end_time).toBe('15:00:00')
})

test('a stay, and someone who can only look, have no such row', async ({ page }) => {
  await fake(page, { items: [...day(), item({ kind: 'lodging', title: 'Harbor hotel', start_time: '15:00:00' })] })
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: /Harbor hotel/ }).first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByText('Running late or early?')).toHaveCount(0)
})
test('viewers see no such row', async ({ page }) => {
  await fake(page, { items: day() }, { role: 'viewer' })
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: /^Old palace/ }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByText('Running late or early?')).toHaveCount(0)
})

// Long names, a clash and a full list, on the smallest and a usual phone.
for (const [width, height] of [[320, 568], [375, 647], [390, 797]] as const) {
  test(`the popups fit a screen ${width} wide`, async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Phone sizes only')
    await page.setViewportSize({ width, height })
    const items = [item({ title: 'Old palace of the kings', address: 'Carrer de la Sample Llarga 279, 08000 Sampletown del Mar, Spain', links: ['https://tickets.example.org/1'], start_time: '12:00:00', end_time: '15:00:00' }),
      ...['River park and the gardens behind it', 'Viewpoint', 'Market hall'].map((title, n) => item({ title, start_time: `15:${10 + n * 10}:00` })), item({ title: 'Corner table with a view of the harbor', kind: 'food', start_time: '18:00:00' })]
    await fake(page, { items, documents: [{ id: 'd', trip_id: TRIP, item_id: items[0]!.id, kind: 'file', title: 'Palace tickets', visibility: 'shared', mime_type: 'application/pdf', path: 'x/d', created_by: ME, created_at: '2030-01-01T00:00:00Z' }] })
    await page.goto(`trip/${TRIP}`)
    await page.getByRole('button', { name: /^Old palace/ }).click()
    const sheet = page.getByRole('dialog')
    const size = () => sheet.evaluate((e) => ({ over: e.scrollHeight - e.clientHeight, wide: e.scrollWidth - e.clientWidth, share: e.clientHeight / innerHeight }))
    await expect(sheet.getByText('Palace tickets')).toBeVisible()
    if (height > 600) expect((await size()).over, 'the event fits without scrolling').toBeLessThanOrEqual(0)
    await page.getByRole('button', { name: 'Running late or early?' }).click()
    await sheet.getByLabel('Ended').fill('17:50')
    await expect(sheet.getByText(/late$/)).toBeVisible()
    const now = await size()
    expect(now.wide).toBeLessThanOrEqual(0)
    expect(now.share).toBeLessThanOrEqual(.751)
    const taps = await sheet.locator('.locktime[aria-pressed], .actions > *').evaluateAll((all) => all.map((e) => e.getBoundingClientRect()).map((r) => [r.height, r.right]))
    for (const [tall, right] of taps) { expect(tall).toBeGreaterThanOrEqual(43.9); expect(right).toBeLessThanOrEqual(width) }
  })
}
