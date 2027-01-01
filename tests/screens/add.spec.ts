import { expect, test, type Page } from '@playwright/test'
import { fake, item, TRIP } from './fake.ts'

const sheet = (page: Page) => page.getByRole('dialog')
const save = (page: Page) => sheet(page).getByRole('button', { name: 'Save', exact: true })
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }

const suggest = (page: Page, asked: string[] = []) => page.route('https://photon.komoot.io/**', (route) => {
  asked.push(new URL(route.request().url()).searchParams.get('q')!)
  return route.fulfill({ headers: cors, json: { features: [
    { geometry: { coordinates: [-9.1, 38.7] }, properties: { name: 'Sample Tavern', street: 'Sample Street', housenumber: '4', city: 'Sampletown' } }] } })
})
const start = async (page: Page, what: string) => {
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: `Add ${what}`, exact: true }).click()
}

test('each type asks for its place first, then only the day and time, in three quarters of the screen', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Phone sizes only')
  await page.setViewportSize({ width: 393, height: 790 })
  await fake(page)
  for (const [what, fields] of [['activity', ['Day', 'Time']], ['food', ['Day', 'Time']], ['stay', ['Check in', 'Check-in time', 'Drop bags early', 'Check out', 'Check-out time']]] as const) {
    await start(page, what)
    await expect(sheet(page).locator('input, select, textarea')).toHaveCount(1)
    await sheet(page).getByLabel('Name').fill('Sample place')
    await sheet(page).getByRole('button', { name: 'Just use “Sample place”' }).click()
    await expect(sheet(page).locator('input, select, textarea')).toHaveCount(fields.length)
    for (const label of fields) await expect(sheet(page).getByLabel(label, { exact: true })).toBeInViewport({ ratio: 1 })
    await expect(sheet(page).getByRole('button', { name: `Add ${what}` })).toBeInViewport({ ratio: 1 })
    // Once the room for the keyboard is gone.
    await expect.poll(() => sheet(page).evaluate((e) => e.scrollHeight - e.clientHeight), `${what} needs no scrolling`).toBeLessThanOrEqual(1)
    expect(await sheet(page).evaluate((e) => e.clientHeight / innerHeight)).toBeLessThanOrEqual(.75)
  }
})

test('a stay keeps its days and its check-in and check-out times', async ({ page }) => {
  const db = await fake(page)
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: 'Tuesday, Jun 4', exact: true }).click()
  await page.getByRole('button', { name: 'Add stay', exact: true }).click()
  await sheet(page).getByLabel('Name').fill('Harbor hotel')
  await sheet(page).getByRole('button', { name: /^Just use/ }).click()
  await expect(sheet(page).getByLabel('Check in', { exact: true })).toHaveValue('2030-06-04')
  await expect(sheet(page).getByLabel('Check-out time')).toBeDisabled()
  await sheet(page).getByLabel('Check-in time').fill('15:00')
  await sheet(page).getByLabel('Check out', { exact: true }).selectOption('2030-06-05')
  await sheet(page).getByLabel('Check-out time').fill('11:00')
  await sheet(page).getByRole('button', { name: 'Add stay' }).click()
  await expect(sheet(page)).toHaveCount(0)
  expect(db.tables.items![0]).toMatchObject({ kind: 'lodging', title: 'Harbor hotel', day: '2030-06-04', end_day: '2030-06-05', start_time: '15:00', end_time: '11:00' })
  // The itinerary says both.
  await expect(page.getByRole('button', { name: /Harbor hotel.*3:00 PM/s }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Wednesday, Jun 5', exact: true }).click()
  await expect(page.getByRole('button', { name: /Harbor hotel.*11:00 AM/s }).first()).toBeVisible()
})

test('bags can be dropped at a stay before check-in, and taken off again', async ({ page }) => {
  const db = await fake(page, { items: [item({ title: 'Harbor hotel', kind: 'lodging', start_time: '15:00:00', end_day: '2030-06-05', address: '1 Sample Street' })] })
  await page.goto(`trip/${TRIP}`)
  const row = (name: RegExp) => page.locator('.itinerary .timeline').getByRole('button', { name })
  const edit = async (time: string) => {
    await sheet(page).getByRole('button', { name: 'Edit', exact: true }).click()
    await sheet(page).last().getByLabel('Drop bags early').fill(time)
    await save(page).click()
  }
  await row(/Check in at Harbor hotel/).click()
  await edit('16:00')
  await expect(sheet(page).getByRole('alert')).toContainText('Dropping bags comes before check-in')
  await sheet(page).last().getByLabel('Drop bags early').fill('10:30')
  await save(page).click()
  await expect(sheet(page)).toHaveCount(0)
  expect(db.tables.items![0]).toMatchObject({ bags_time: '10:30', start_time: '15:00', address: '1 Sample Street' })
  await expect(page.locator('.page:not([inert]) .timeline .stophead .name > span:first-child')).toHaveText(['Drop bags at Harbor hotel', 'Check in at Harbor hotel'])
  await row(/Drop bags at Harbor hotel.*10:30 AM/s).click()
  await expect(sheet(page).getByText('Drop bags')).toBeVisible()
  await edit('')
  await expect(sheet(page)).toHaveCount(0)
  await expect(row(/Drop bags/)).toHaveCount(0)
  expect(db.tables.items![0]!.bags_time).toBeNull()
})

test('editing changes the day and time, and leaves everything it does not show alone', async ({ page }) => {
  const full = { title: 'Castle', day: '2030-06-03', start_time: '10:00:00', end_time: '12:00:00', status: 'booked', reserved_time: '10:15:00', address: '1 Sample Street', lat: 38.7, lng: -9.1, notes: 'Bring water',
    url: 'https://example.com/a', links: ['https://example.com/b'], cost_per_person: 12.5, currency: 'EUR', cost_estimated: true, travel_mode: 'walk', travel_minutes: 15, travel_note: 'Uphill', optional: true }
  const db = await fake(page, { items: [item(full)] })
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: /^Castle/ }).first().click()
  await sheet(page).getByRole('button', { name: 'Edit', exact: true }).click()
  await sheet(page).last().getByLabel('Day', { exact: true }).selectOption('2030-06-04')
  await sheet(page).last().getByLabel('Starts').fill('09:30')
  // A new name for the same place keeps the place.
  await sheet(page).last().getByRole('button', { name: 'Change' }).click()
  await sheet(page).last().getByLabel('Name').fill('Old castle')
  await sheet(page).last().getByRole('button', { name: /^Rename to “Old castle”/ }).click()
  await save(page).click()
  await expect.poll(() => db.writes.filter((w) => w.table === 'items').length).toBe(1)
  expect(db.tables.items![0]).toMatchObject({ ...full, title: 'Old castle', day: '2030-06-04', start_time: '09:30', end_time: '12:00' })
})

test('an event without a time can be put after another one', async ({ page }) => {
  const [a, b, c] = [item({ title: 'First', position: 1 }), item({ title: 'Second', position: 2 }), item({ title: 'Third', position: 3 })]
  const db = await fake(page, { items: [a, b, c] })
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: /Third/ }).first().click()
  await sheet(page).getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(sheet(page).last().getByLabel('After')).toHaveValue(b.id)
  await sheet(page).last().getByLabel('After').selectOption(a.id)
  await save(page).click()
  await expect.poll(() => Number(db.tables.items!.find((i) => i.id === c.id)!.position)).toBeLessThan(2) // it starts at 3
  expect(Number(db.tables.items!.find((i) => i.id === c.id)!.position)).toBeGreaterThan(1)
})

test('typing sends nothing, Find searches once, and picking a place puts it on the map', async ({ page }) => {
  const db = await fake(page)
  const asked: string[] = []
  await suggest(page, asked)
  await start(page, 'food')
  await sheet(page).getByLabel('Name').pressSequentially('tavern', { delay: 40 })
  await page.waitForTimeout(1000)
  expect(asked, 'nothing is sent while typing').toEqual([])
  await sheet(page).getByRole('button', { name: 'Find “tavern”' }).click()
  await sheet(page).getByRole('button', { name: /^Sample Tavern/ }).click()
  expect(asked, 'one search').toEqual(['tavern'])
  await expect(sheet(page).getByText('Sample Street 4, Sampletown')).toBeVisible()
  await sheet(page).getByRole('button', { name: 'Add food' }).click()
  await expect(sheet(page)).toHaveCount(0)
  expect(db.tables.items![0]).toMatchObject({ kind: 'food', title: 'Sample Tavern', address: 'Sample Street 4, Sampletown', lat: 38.7, lng: -9.1 })
})

test('a pasted link is kept and never sent to the place search', async ({ page }) => {
  const db = await fake(page)
  const asked: string[] = []
  await suggest(page, asked)
  await start(page, 'stay')
  const name = sheet(page).getByLabel('Name')
  // Typed ones are not searched for or saved as the name either, with a pause or with Return.
  for (const link of ['www.example.com/stay?code=1', 'example.com/stay/1', 'https://www.google.com/search?q=https%3A%2F%2Fexample.com%2Fa']) {
    await name.fill(link)
    await page.waitForTimeout(700)
    await expect(sheet(page).getByRole('button', { name: /^Find/ })).toHaveCount(0)
    await name.press('Enter')
    await expect(name).toBeVisible()
  }
  expect(asked).toEqual([])
  await name.fill('')
  await name.evaluate((e) => {
    const data = new DataTransfer()
    data.setData('text', 'https://www.airbnb.com/rooms/1')
    e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(sheet(page).getByText('Link added. Now give it a name.')).toBeVisible()
  await name.fill('http://user:sample@example.com/a')
  await page.waitForTimeout(800)
  await sheet(page).getByRole('button', { name: 'Use this link' }).click()
  await expect(sheet(page).getByRole('button', { name: 'Add stay' })).toHaveCount(0)
  await name.fill('Harbor flat')
  await sheet(page).getByRole('button', { name: 'Just use “Harbor flat”' }).click()
  await sheet(page).getByRole('button', { name: 'Add stay' }).click()
  await expect(sheet(page)).toHaveCount(0)
  expect(db.tables.items![0]).toMatchObject({ title: 'Harbor flat', url: 'https://www.airbnb.com/rooms/1' })
  expect(asked.filter((q) => /[/@?]/.test(q))).toEqual([])
})

const lookup = (page: Page, legs: unknown[]) => page.route('**/functions/v1/flight-lookup', (route) => (route.request().method() === 'OPTIONS'
  ? route.fulfill({ status: 204, headers: cors }) : route.fulfill({ headers: cors, json: { state: 'ok', legs } })))
const leg = { from: 'JFK', to: 'LIS', fromZone: 'America/New_York', toZone: 'Europe/Lisbon', departsAt: '2030-06-04T00:30:00Z', arrivesAt: '2030-06-04T07:30:00Z', fromTerminal: '4', toTerminal: null }

test('a flight needs only its number and day when the lookup finds it', async ({ page }) => {
  const db = await fake(page)
  await lookup(page, [leg])
  await start(page, 'flight')
  await sheet(page).getByLabel('Flight number').fill('XX 123')
  await sheet(page).getByRole('button', { name: 'Find flight' }).click()
  await expect(sheet(page).getByText('8:30 PM')).toBeVisible()
  await expect(sheet(page).getByText('Mon, Jun 3. Lands Tue, Jun 4. Times are local.')).toBeVisible()
  // Someone else's flight goes away, and the number stays.
  await sheet(page).getByRole('button', { name: 'Not mine' }).click()
  await expect(sheet(page).getByLabel('Flight number')).toHaveValue('XX 123')
  await sheet(page).getByRole('button', { name: 'Find flight' }).click()
  await sheet(page).getByRole('button', { name: 'Add flight' }).click()
  await expect(sheet(page)).toHaveCount(0)
  expect(db.tables.flights![0]).toMatchObject({ flight_number: 'XX123', from_airport: 'JFK', to_airport: 'LIS', from_terminal: '4' })
  expect(db.tables.items![0]).toMatchObject({ kind: 'flight', day: '2030-06-03', start_time: '20:30' })
})

test('a number with more than one flight that day asks which', async ({ page }) => {
  const db = await fake(page)
  await lookup(page, [leg, { ...leg, from: 'LIS', to: 'OPO', fromZone: 'Europe/Lisbon', departsAt: '2030-06-04T09:00:00Z', arrivesAt: '2030-06-04T10:00:00Z' }])
  await start(page, 'flight')
  await sheet(page).getByLabel('Flight number').fill('XX 123')
  await sheet(page).getByRole('button', { name: 'Find flight' }).click()
  await sheet(page).getByRole('button', { name: /^LIS to OPO/ }).click()
  await sheet(page).getByRole('button', { name: 'Add flight' }).click()
  await expect(sheet(page)).toHaveCount(0)
  expect(db.tables.flights![0]).toMatchObject({ from_airport: 'LIS', to_airport: 'OPO' })
})

test('a flight the lookup cannot find is typed in, also from an airport the app does not know', async ({ page }) => {
  const db = await fake(page)
  await lookup(page, [])
  await start(page, 'flight')
  await sheet(page).getByLabel('Flight number').fill('XX 123')
  await sheet(page).getByRole('button', { name: 'Find flight' }).click()
  await expect(sheet(page).getByText("We couldn't find XX 123 that day. Add it yourself.")).toBeVisible()
  const add = sheet(page).getByRole('button', { name: 'Add flight' })
  await sheet(page).getByLabel('From airport').fill('jfk')
  await sheet(page).getByLabel('Leaves at').fill('20:30')
  await sheet(page).getByLabel('To airport').fill('qqq')
  await sheet(page).getByLabel('Lands at').fill('08:30')
  await add.click()
  await expect(sheet(page).getByRole('alert')).toContainText('time zone')
  await sheet(page).getByLabel('QQQ time zone').selectOption('Europe/Lisbon')
  await add.click()
  await expect(sheet(page).getByRole('alert')).toContainText('It lands before it takes off')
  await sheet(page).getByLabel('Lands', { exact: true }).fill('2030-06-04')
  await add.click()
  await expect(sheet(page)).toHaveCount(0)
  expect(db.tables.flights![0]).toMatchObject({ from_airport: 'JFK', to_airport: 'QQQ', departs_at: '2030-06-04T00:30:00.000Z', arrives_at: '2030-06-04T07:30:00.000Z' })
})

test('typing keeps what was typed, and Return never saves', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Phones only')
  const db = await fake(page)
  await suggest(page)
  await start(page, 'activity')
  const name = sheet(page).getByLabel('Name')
  await name.pressSequentially('Tasca do Exmplo')
  await expect(name).toHaveAttribute('autocorrect', 'off')
  // A letter in the middle leaves the cursor there.
  await name.evaluate((e: HTMLInputElement) => e.setSelectionRange(11, 11))
  await page.keyboard.type('e')
  await expect(name).toHaveValue('Tasca do Exemplo')
  expect(await name.evaluate((e: HTMLInputElement) => e.selectionStart)).toBe(12)
  expect(await name.evaluate((e) => getComputedStyle(e).userSelect)).toBe('text')
  await page.keyboard.press('Enter')
  await expect(sheet(page).getByRole('button', { name: /^Sample Tavern/ })).toBeVisible()
  await expect(name).toHaveValue('Tasca do Exemplo')
  expect(db.writes).toHaveLength(0)
})

test('everything can be added from the end of a day, to that day', async ({ page }) => {
  const db = await fake(page)
  await page.goto(`trip/${TRIP}`)
  await expect(page.getByRole('navigation', { name: 'Add', exact: true }).getByRole('button')).toHaveText(['Activity', 'Food', 'Travel', 'Stay', 'Flight'])
  await page.getByRole('button', { name: 'Tuesday, Jun 4', exact: true }).click()
  await page.getByRole('button', { name: 'Add to Tuesday, Jun 4', exact: true }).click()
  await expect(sheet(page).getByRole('heading', { name: 'Add to Tuesday' })).toBeVisible()
  const rows = sheet(page).getByRole('listitem').getByRole('button')
  await expect(rows).toHaveText(['Activity', 'Food', 'Travel', 'Stay', 'Flight'])
  await rows.filter({ hasText: 'Food' }).click()
  await sheet(page).getByLabel('Name').fill('Sample lunch')
  await sheet(page).getByRole('button', { name: /^Just use/ }).click()
  await sheet(page).getByRole('button', { name: 'Add food' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(db.tables.items!.map((i) => [i.title, i.kind, i.day])).toEqual([['Sample lunch', 'food', '2030-06-04']])
})

test('an add popup is only as tall as its field, and grows once when someone types', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Phone sizes only')
  await page.setViewportSize({ width: 393, height: 800 })
  await fake(page)
  const tall = () => sheet(page).evaluate((e) => e.getBoundingClientRect().height / innerHeight)
  for (const what of ['activity', 'food', 'stay']) {
    await start(page, what)
    expect(await tall(), what).toBeLessThan(.3)
    await expect(sheet(page).getByRole('button', { name: 'Close' })).not.toBeFocused()
    await sheet(page).getByLabel('Name').tap()
    const typing = await tall()
    await page.keyboard.type('Sample')
    expect(await tall(), `${what} while typing`).toBe(typing)
    await sheet(page).getByRole('button', { name: 'Close' }).click()
    await expect(sheet(page)).toHaveCount(0)
    // Closing steps back in the history a moment later, which would stop the next page from loading.
    await page.waitForFunction(() => !(history.state as { sheet?: number } | null)?.sheet)
  }
})

test('travel to another place finds it in the same kind of field', async ({ page }) => {
  const db = await fake(page, { items: [item({ title: 'Museum', start_time: '10:00:00' })] })
  await page.route(/photon\.komoot\.io/, (r) => r.fulfill({ json: { features: [{ geometry: { coordinates: [-9.1, 38.7] }, properties: { name: 'Sample cafe', city: 'Lisbon', country: 'Portugal' } }] } }))
  await start(page, 'travel')
  await sheet(page).getByRole('combobox', { name: 'Where to' }).selectOption('other')
  await sheet(page).getByLabel('Find a place').fill('Sample cafe')
  await sheet(page).getByRole('button', { name: 'Find “Sample cafe”' }).click()
  await sheet(page).getByRole('button', { name: /Sample cafe.*Lisbon/ }).click()
  // The field makes way for the answer.
  await expect(sheet(page).getByLabel('Find a place')).toHaveCount(0)
  await expect(sheet(page).getByRole('combobox', { name: 'Where to' }).locator('option:checked')).toHaveText('Sample cafe')
  await sheet(page).getByRole('button', { name: 'Add walk' }).click()
  await expect(sheet(page)).toHaveCount(0)
  expect(db.tables.items!.find((i) => i.kind === 'transport')).toMatchObject({ title: 'Walk to Sample cafe', lat: 38.7, lng: -9.1 })
})

test('the name starts as the place, and changing it keeps the street for the map', async ({ page }) => {
  // Saved with the street only in its name.
  const [old, walk] = [item({ title: 'Rua Example', address: '4000-001 Porto, Portugal', lat: 41, lng: -8, start_time: '10:00:00' }),
    item({ title: 'Walk back to Rua Example', kind: 'transport', travel_mode: 'walk', address: '4000-001 Porto, Portugal', lat: 41, lng: -8, start_time: '18:00:00' })]
  const db = await fake(page, { items: [old, walk, item({ title: 'Museum', address: '3 Sample St, Porto', lat: 41.01, lng: -8, start_time: '12:00:00' })] })
  const names = page.locator('.page:not([inert]) .timeline :is(.name, .wayhead) > span:first-child')
  const edit = async () => { await sheet(page).getByRole('button', { name: 'Edit', exact: true }).click(); return sheet(page).last().getByLabel('Name', { exact: true }) }
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: /^Rua Example/ }).first().click()
  const name = await edit()
  await expect(name).toHaveValue('Rua Example')
  await name.fill('Dinner with friends')
  await save(page).click()
  await expect(sheet(page)).toHaveCount(0)
  const full = 'Rua Example, 4000-001 Porto, Portugal'
  expect(db.tables.items![0]).toMatchObject({ title: 'Dinner with friends', place_name: 'Rua Example', address: full, lat: 41 })
  await expect(names).toHaveText(['Dinner with friends', 'Walk to Museum', 'Museum', 'Walk back to Dinner with friends'])
  const q = new URL((await page.locator('.page:not([inert])').getByRole('link', { name: 'Open Whole day route' }).getAttribute('href'))!).searchParams
  expect([q.get('origin'), q.get('waypoints'), q.get('destination')]).toEqual([full, '3 Sample St, Porto', full])

  // Emptied, it goes back to the place's own name.
  await page.getByRole('button', { name: /^Dinner with friends/ }).first().click()
  await expect(sheet(page).getByText(full)).toBeVisible()
  await (await edit()).fill('')
  await save(page).click()
  await expect(sheet(page)).toHaveCount(0)
  expect(db.tables.items![0]).toMatchObject({ title: 'Rua Example', place_name: null, address: full })
})

test('a place can be named while adding it, and another place keeps that name', async ({ page }) => {
  const db = await fake(page)
  await suggest(page)
  await start(page, 'food')
  const find = async () => {
    await sheet(page).getByLabel('Name').fill('tavern')
    await sheet(page).getByRole('button', { name: 'Find “tavern”' }).click()
    await sheet(page).getByRole('button', { name: /^Sample Tavern/ }).click()
  }
  await find()
  await expect(sheet(page).getByLabel('Name')).toHaveValue('Sample Tavern')
  await sheet(page).getByLabel('Name').fill('Birthday')
  await sheet(page).getByRole('button', { name: 'Change' }).click()
  await find()
  await expect(sheet(page).getByLabel('Name')).toHaveValue('Birthday')
  await sheet(page).getByRole('button', { name: 'Add food' }).click()
  await expect(sheet(page)).toHaveCount(0)
  expect(db.tables.items![0]).toMatchObject({ title: 'Birthday', place_name: 'Sample Tavern', address: 'Sample Street 4, Sampletown' })
})
