import { expect, test, type Page } from '@playwright/test'
import { fake, item, TRIP } from './fake.ts'

const sheet = (page: Page) => page.getByRole('dialog')
const save = (page: Page) => sheet(page).getByRole('button', { name: 'Save', exact: true })
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }

test('each type asks only for its essentials, without scrolling', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Phone sizes only')
  await page.setViewportSize({ width: 393, height: 790 })
  await fake(page)
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: 'Add activity' }).click()
  for (const [type, fields] of [['Activity', ['Day', 'Starts']], ['Food', ['Day', 'Starts']], ['Transport', ['Day', 'Starts']],
    ['Stay', ['Check in', 'Check out']]] as const) {
    await sheet(page).getByText(type, { exact: true }).click()
    const shown = sheet(page).locator('fieldset label:not(.kinds label, .placepicker label)').filter({ visible: true })
    await expect(sheet(page).getByLabel('Name', { exact: true })).toBeInViewport({ ratio: 1 })
    await expect(shown).toHaveCount(fields.length)
    for (const label of fields) await expect(shown.filter({ hasText: new RegExp(`^${label}`) }).locator('input, select')).toBeInViewport({ ratio: 1 })
    await expect(sheet(page).getByText('More details')).toBeInViewport({ ratio: 1 })
    await expect(save(page)).toBeInViewport({ ratio: 1 })
    expect(await sheet(page).evaluate((e) => e.scrollHeight - e.clientHeight), `${type} needs no scrolling`).toBeLessThanOrEqual(1)
  }
  await sheet(page).getByText('Note', { exact: true }).click()
  await expect(sheet(page).getByLabel('Notes')).toBeVisible()
})

test('the day comes from the page you are on, and a stay keeps its nights', async ({ page }) => {
  const db = await fake(page)
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: 'Tuesday, Jun 4', exact: true }).click()
  await page.getByRole('button', { name: 'Add stay', exact: true }).click()
  await expect(sheet(page).getByRole('combobox', { name: 'Check in' })).toHaveValue('2030-06-04')
  await page.getByLabel('Name', { exact: true }).fill('Harbor hotel')
  await sheet(page).getByRole('combobox', { name: 'Check out' }).selectOption('2030-06-05')
  await save(page).click()
  await expect(sheet(page)).toHaveCount(0)
  expect(db.tables.items![0]).toMatchObject({ kind: 'lodging', title: 'Harbor hotel', day: '2030-06-04', end_day: '2030-06-05', start_time: null })
})

test('editing opens the details that are filled in, and saving keeps every one', async ({ page }) => {
  const full = { title: 'Castle', day: '2030-06-03', start_time: '10:00:00', end_time: '12:00:00', status: 'booked', reserved_time: '10:15:00', address: '1 Sample Street', notes: 'Bring water',
    url: 'https://example.com/a', links: ['https://example.com/b'], cost_per_person: 12.5, currency: 'EUR', cost_estimated: true, travel_mode: 'walk', travel_minutes: 15, travel_note: 'Uphill', optional: true }
  const db = await fake(page, { items: [item(full)] })
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: /^Castle/ }).first().click()
  await sheet(page).getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(page.getByLabel('Address')).toBeVisible()
  // Folding it and changing the type must not drop anything either.
  await sheet(page).getByText('Food', { exact: true }).click()
  await page.getByText('More details').click()
  await expect(page.getByLabel('Address')).toBeHidden()
  await save(page).click()
  await expect.poll(() => db.writes.filter((w) => w.table === 'items').length).toBe(1)
  const same = (t: unknown) => String(t).slice(0, 5)
  const now = db.tables.items![0]!
  const { start_time, end_time, reserved_time, ...rest } = full
  expect(now).toMatchObject({ ...rest, kind: 'food' })
  expect([now.start_time, now.end_time, now.reserved_time].map(same)).toEqual([start_time, end_time, reserved_time].map(same))
})

test('one field finds a place, and a pasted link leaves a typed name alone', async ({ page }) => {
  const db = await fake(page)
  await page.route('https://photon.komoot.io/**', (route) => route.fulfill({ headers: cors, json: { features: [
    { geometry: { coordinates: [-9.1, 38.7] }, properties: { name: 'Sample Tavern', street: 'Sample Street', housenumber: '4', city: 'Sampletown' } }] } }))
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: 'Add activity' }).click()
  const name = page.getByLabel('Name', { exact: true })
  await name.fill('tavern')
  await page.getByRole('button', { name: 'Find this place' }).click()
  await page.getByRole('button', { name: /^Sample Tavern/ }).click()
  await expect(name).toHaveValue('Sample Tavern')
  await name.fill('Dinner with friends')
  await name.evaluate((e) => {
    const data = new DataTransfer()
    data.setData('text', 'https://www.airbnb.com/rooms/1')
    e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(page.getByText(/^Link added/)).toBeVisible()
  await expect(name).toHaveValue('Dinner with friends')
  await save(page).click()
  await expect(sheet(page)).toHaveCount(0)
  expect(db.tables.items![0]).toMatchObject({ title: 'Dinner with friends', url: 'https://www.airbnb.com/rooms/1', lat: 38.7, lng: -9.1 })
})

test('place search is asked only on Find, and never gets a link', async ({ page }) => {
  await fake(page)
  const asked: (string | null)[] = []
  await page.route(/photon\.komoot\.io|nominatim\.openstreetmap\.org/, (route) => {
    asked.push(new URL(route.request().url()).searchParams.get('q'))
    return route.fulfill({ headers: cors, json: { features: [] } })
  })
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: 'Add activity' }).click()
  const name = page.getByLabel('Name', { exact: true })
  const find = page.getByRole('button', { name: 'Find this place' })
  for (const link of ['https://user:sample@example.com/a', 'www.example.com/stay?code=1', 'example.com/stay/1', 'https://www.google.com/search?q=https%3A%2F%2Fexample.com%2Fa']) {
    await name.fill(link)
    await find.click()
    await expect(page.getByText(/^That looks like a link/)).toBeVisible()
  }
  await name.fill('')
  await name.pressSequentially('tavern')
  await name.blur()
  await page.waitForTimeout(500)
  expect(asked).toEqual([])
  await find.click()
  await expect(page.getByText(/^No places found/)).toBeVisible()
  expect(asked).toEqual(['tavern'])
})

test('a flight needs only its number and day when the lookup finds it', async ({ page }) => {
  const db = await fake(page)
  await page.route('**/functions/v1/flight-lookup', (route) => (route.request().method() === 'OPTIONS' ? route.fulfill({ status: 204, headers: cors })
    : route.fulfill({ headers: cors, json: { state: 'ok', legs: [{ from: 'JFK', to: 'LIS', fromZone: 'America/New_York', toZone: 'Europe/Lisbon', departsAt: '2030-06-04T00:30:00Z', arrivesAt: '2030-06-04T07:30:00Z', fromTerminal: '4', toTerminal: null }] } })))
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: 'Add flight', exact: true }).click()
  await page.getByLabel('Flight number').fill('XX 123')
  await sheet(page).getByRole('button', { name: 'Look up flight' }).click()
  await expect(sheet(page).getByText('Leaves Mon, Jun 3, 8:30 PM, terminal 4')).toBeVisible()
  await expect(sheet(page).getByLabel('Departs (local time)')).toBeHidden()
  await sheet(page).getByRole('button', { name: 'Save flight' }).click()
  await expect(sheet(page)).toHaveCount(0)
  expect(db.tables.flights![0]).toMatchObject({ flight_number: 'XX123', from_airport: 'JFK', to_airport: 'LIS', from_terminal: '4' })
})

test('a flight the lookup cannot find opens the fields to type it in', async ({ page }) => {
  await fake(page)
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: 'Add flight', exact: true }).click()
  await page.getByLabel('Flight number').fill('XX 123')
  await sheet(page).getByRole('button', { name: 'Look up flight' }).click()
  await expect(sheet(page).getByLabel('Departs (local time)')).toBeVisible()
  await expect(sheet(page).getByText(/You can fill in the details below/)).toBeVisible()
  await expect(sheet(page).getByRole('button', { name: 'Save flight' })).toBeVisible()
})

test('typing keeps what was typed, and Return puts the keyboard away instead of saving', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Phones only')
  const db = await fake(page)
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: 'Add activity' }).click()
  const name = page.getByLabel('Name', { exact: true })
  await name.pressSequentially('Tasca do Exmplo')
  await expect(name).toHaveValue('Tasca do Exmplo')
  await expect(name).toHaveAttribute('autocorrect', 'off')
  // A letter in the middle leaves the cursor there.
  await name.evaluate((e: HTMLInputElement) => e.setSelectionRange(11, 11))
  await page.keyboard.type('e')
  await expect(name).toHaveValue('Tasca do Exemplo')
  expect(await name.evaluate((e: HTMLInputElement) => e.selectionStart)).toBe(12)
  expect(await name.evaluate((e) => getComputedStyle(e).userSelect)).toBe('text')
  await page.keyboard.press('Enter')
  await expect(name).not.toBeFocused()
  await expect(sheet(page)).toBeVisible()
  expect(db.writes).toHaveLength(0)
  await save(page).click()
  await expect(sheet(page)).toHaveCount(0)
  expect(db.tables.items![0]).toMatchObject({ title: 'Tasca do Exemplo' })
})

test('everything can be added from the end of a day, to that day', async ({ page }) => {
  const db = await fake(page)
  await page.goto(`trip/${TRIP}`)
  await expect(page.getByRole('navigation', { name: 'Add', exact: true }).getByRole('button')).toHaveText(['Activity', 'Food', 'Travel', 'Stay', 'Flight'])
  await page.getByRole('button', { name: 'Tuesday, Jun 4', exact: true }).click()
  await page.getByRole('button', { name: 'Add to Tuesday, Jun 4', exact: true }).click()
  await expect(sheet(page).getByRole('heading', { name: 'Add to Tuesday' })).toBeVisible()
  const rows = sheet(page).getByRole('listitem').getByRole('button')
  await expect(rows).toHaveText(['Activity', 'Food', 'Walk, train or taxi', 'Stay', 'Flight'])
  await rows.filter({ hasText: 'Food' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Sample lunch')
  await sheet(page).last().getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(db.tables.items!.map((i) => [i.title, i.kind, i.day])).toEqual([['Sample lunch', 'food', '2030-06-04']])
})
