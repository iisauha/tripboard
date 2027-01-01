import { expect, test } from '@playwright/test'
import { fake, flight, item, TRIP } from './fake.ts'

const stops = (n: number) => Array.from({ length: n }, (_, i) => item({ title: `Stop ${i + 1}`, start_time: `${String(9 + i).padStart(2, '0')}:00:00`, lat: 41 + i / 100, lng: 2 }))
const at = (n: number) => `${41 + (n - 1) / 100},2`

test('one tap opens the whole day, and it follows a new time and a swapped backup', async ({ page }) => {
  const [a, b, c] = stops(3) as [ReturnType<typeof item>, ReturnType<typeof item>, ReturnType<typeof item>]
  const spare = item({ title: 'Spare', day: null, option_group_id: 'g', lat: 41.5, lng: 2 })
  const db = await fake(page, { items: [a, b, Object.assign(c, { option_group_id: 'g' }), spare, item({ title: 'Lunch', start_time: '11:30:00' })],
    option_groups: [{ id: 'g', trip_id: TRIP, title: 'Stop 3', day: '2030-06-03', start_time: '11:00:00', chosen_item_id: c.id }] })
  await page.goto(`trip/${TRIP}`)
  const row = page.getByRole('link', { name: 'Open Whole day route' })
  const link = async () => { const q = new URL((await row.getAttribute('href'))!).searchParams; return [q.get('origin'), q.get('waypoints'), q.get('destination')] }
  await expect(page.locator('.routerow')).toContainText('Lunch has no place yet')
  expect(await link()).toEqual([at(1), at(2), at(3)])

  // Moved by hand, in the event itself.
  await page.getByRole('button', { name: /^Stop 1/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Starts').fill('10:30')
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(link).toEqual([at(2), at(1), at(3)])

  await page.getByRole('button', { name: /^Stop 3/ }).click()
  await page.getByRole('button', { name: 'Backup: Spare' }).click()
  await page.getByRole('button', { name: 'Use Spare' }).click()
  await expect.poll(link).toEqual([at(2), at(1), '41.5,2'])
  expect(db.tables.items!.find((i) => i.title === 'Spare')!.day).toBe('2030-06-03')
})

test('a long day says how it opens and loses no stop', async ({ page, isMobile }) => {
  await fake(page, { items: stops(8) })
  await page.goto(`trip/${TRIP}`)
  if (!isMobile) return expect(page.getByRole('link', { name: 'Open Whole day route' })).toHaveAttribute('href', /waypoints=/)
  await page.getByRole('button', { name: 'Open Whole day route' }).click()
  const sheet = page.getByRole('dialog')
  const all = new URL((await sheet.getByRole('link', { name: 'Open all 8 stops' }).getAttribute('href'))!).searchParams
  expect(all.get('waypoints')!.split('|')).toEqual([2, 3, 4, 5, 6, 7].map(at))
  await expect(sheet.locator('.routeparts a')).toHaveCount(2)
  const height = (await sheet.boundingBox())!.height
  expect(height).toBeLessThanOrEqual(page.viewportSize()!.height * .75)
})

test('the link carries addresses, and the open map looks up the stops that only have one', async ({ page }) => {
  const db = await fake(page, { items: [
    item({ title: 'Check in', start_time: '09:00:00', address: '12 Example St, Sampletown', lat: 41, lng: 2 }),
    item({ title: 'Lunch @ Sample Cafe', start_time: '10:00:00', address: 'Old Quarter, Sampletown' }),
    item({ title: 'Museum', start_time: '11:00:00', address: '9 Lost St, Sampletown' })] })
  const asked: string[] = []
  await page.route('https://photon.komoot.io/**', (r) => {
    const q = new URL(r.request().url()).searchParams.get('q')!
    asked.push(q)
    return r.fulfill({ json: { features: q.startsWith('Sample Cafe') ? [{ geometry: { coordinates: [2.02, 41.01] }, properties: { name: 'Sample Cafe' } }] : [] } })
  })
  await page.goto(`trip/${TRIP}`)
  const q = new URL((await page.getByRole('link', { name: 'Open Whole day route' }).getAttribute('href'))!).searchParams
  expect([q.get('origin'), q.get('waypoints'), q.get('destination')]).toEqual(['12 Example St, Sampletown', 'Sample Cafe, Old Quarter, Sampletown', '9 Lost St, Sampletown'])
  expect(asked).toEqual([])
  await page.getByRole('button', { name: /map/i }).first().click()
  await expect(page.locator('.maphint')).toHaveText(/^3\. Museum: not found/)
  expect(asked).toEqual(['Sample Cafe, Old Quarter, Sampletown', '9 Lost St, Sampletown', 'Lost St, Sampletown'])

  // Found once, saved on the event, and not asked again after a fresh start.
  await expect.poll(() => db.tables.items!.map((i) => i.lat)).toEqual([41, 41.01, null])
  await page.reload()
  await page.getByRole('button', { name: /map/i }).first().click()
  await expect(page.locator('.maphint')).toHaveText(/^3\. Museum: not found/)
  expect(asked.slice(3)).toEqual(['9 Lost St, Sampletown', 'Lost St, Sampletown'])
})

test('landing, dropping bags and checking in are three stops, on the route and on the map', async ({ page }) => {
  const fly = item({ title: 'Flight to Lisbon', kind: 'flight', day: '2030-06-02', start_time: '22:00:00' })
  const ride = item({ title: 'Taxi', kind: 'transport', travel_mode: 'taxi', option_group_id: 'g', start_time: '10:00:00' })
  const stay = item({ title: 'Harbor hotel', kind: 'lodging', end_day: '2030-06-05', bags_time: '10:45:00', start_time: '15:00:00', address: '1 Sample Street, Sampletown', lat: 38.71, lng: -9.14 })
  await fake(page, { items: [fly, ride, stay], flights: [flight(fly.id)],
    option_groups: [{ id: 'g', trip_id: TRIP, title: 'Ride', day: '2030-06-03', flight_item_id: fly.id, leg: 'from_airport', chosen_item_id: ride.id }] })
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: 'Monday, Jun 3', exact: true }).click()
  const row = page.locator('.page:not([inert])').getByRole('link', { name: 'Open Whole day route' })
  await expect(page.locator('.page:not([inert]) .routerow')).toContainText('3 stops by car')
  const q = new URL((await row.getAttribute('href'))!).searchParams
  expect([q.get('origin'), q.get('waypoints'), q.get('destination')]).toEqual(['LIS airport', null, '1 Sample Street, Sampletown'])
  await page.locator('.page:not([inert])').getByRole('button', { name: /map/i }).first().click()
  await expect(page.locator('.mappin')).toHaveText(['1', '2 · 3'])
  await expect(page.locator('.mappin').last()).toHaveAttribute('aria-label', '2. Drop bags at Harbor hotel\n3. Check in at Harbor hotel')
})

test('a typed address nobody finds still works: saved, sent to Google Maps, and put on the map by hand', async ({ page }) => {
  const db = await fake(page, { items: [item({ title: 'Museum', start_time: '09:00:00', address: '1 Sample St, Sampletown', lat: 41, lng: 2 })] })
  await page.route('https://photon.komoot.io/**', (r) => r.fulfill({ json: { features: [] } }))
  await page.route('https://nominatim.openstreetmap.org/**', (r) => r.fulfill({ json: [] }))
  await page.route('https://tiles.openfreemap.org/**', (r) => r.fulfill({ json: { version: 8, sources: {}, layers: [] } }))
  await page.goto(`trip/${TRIP}`)
  const sheet = page.getByRole('dialog')
  await page.getByRole('button', { name: /^Add to / }).first().click()
  await sheet.getByRole('listitem').getByRole('button', { name: 'Food' }).click()
  await sheet.getByRole('textbox', { name: 'Name' }).fill('9 Lost Lane, Sampletown')
  await sheet.getByRole('button', { name: /^Find/ }).click()
  await expect(sheet.getByText('No places found.')).toBeVisible()
  if (process.env.SHOT) await page.screenshot({ path: `/tmp/find-${test.info().project.name}.png` })
  await sheet.getByRole('button', { name: /^Use this address/ }).click()
  await sheet.getByRole('button', { name: 'Add food', exact: true }).click()
  await expect(sheet).toHaveCount(0)
  expect(db.tables.items!.at(-1)).toMatchObject({ address: '9 Lost Lane, Sampletown', lat: null })
  const q = new URL((await page.getByRole('link', { name: 'Open Whole day route' }).getAttribute('href'))!).searchParams
  expect(q.get('destination')).toBe('9 Lost Lane, Sampletown')

  await page.getByRole('button', { name: /map/i }).first().click()
  const hint = page.locator('.maphint')
  await expect(hint).toContainText('not found')
  await hint.getByRole('button', { name: /^Place 9 Lost Lane/ }).click()
  await page.locator('.daymap canvas').click({ position: { x: 90, y: 90 } })
  await expect(page.locator('.mappin.draft')).toHaveText('2')
  if (process.env.SHOT) await page.screenshot({ path: `/tmp/place-${test.info().project.name}.png` })
  await hint.getByRole('button', { name: 'Save' }).click()
  await expect.poll(() => typeof db.tables.items!.at(-1)!.lat).toBe('number')
  await expect(page.locator('.mappin')).toHaveCount(2)
  await expect(hint).toHaveCount(0)
})

test('every item gives directions from where you are, without the app asking for a location', async ({ page }) => {
  await page.addInitScript(() => { navigator.geolocation.getCurrentPosition = navigator.geolocation.watchPosition = () => { throw new Error('asked for the location') } })
  const fly = item({ title: 'Flight to Lisbon', kind: 'flight', start_time: '20:00:00' })
  const ride = item({ title: 'Taxi', kind: 'transport', travel_mode: 'taxi', option_group_id: 'g', start_time: '17:00:00' })
  await fake(page, { items: [
    item({ title: 'Museum', start_time: '09:00:00', address: '1 Sample St, Sampletown' }),
    item({ title: 'Walk to Sample Cafe', kind: 'transport', travel_mode: 'walk', start_time: '10:00:00', address: '2 Sample St, Sampletown' }),
    item({ title: 'Free time', start_time: '11:00:00' }), ride, fly],
  flights: [{ ...flight(fly.id), departs_at: '2030-06-03T20:00:00Z', arrives_at: '2030-06-04T06:00:00Z' }], option_groups: [{ id: 'g', trip_id: TRIP, title: 'Ride', day: '2030-06-03', flight_item_id: fly.id, leg: 'to_airport', chosen_item_id: ride.id, place_title: 'Flat', place_address: '3 Sample St, Sampletown' }] })
  await page.goto(`trip/${TRIP}`)
  const sheet = page.getByRole('dialog')
  const from = flight(fly.id).from_airport
  for (const [row, link, to] of [
    [/Museum/, 'Directions', '1 Sample St, Sampletown'],
    [/Walk to Sample Cafe/, 'From here', '2 Sample St, Sampletown'],
    [/Taxi/, 'From here', `${from} airport`],
    [/to Lisbon|JFK to/, 'Directions', `${from} airport`],
  ] as const) {
    await page.locator('.page:not([inert]) :is(.stophead, .wayhead)').filter({ hasText: row }).first().click()
    const q = new URL((await sheet.getByRole('link', { name: link, exact: true }).getAttribute('href'))!).searchParams
    expect([q.get('origin'), q.get('destination')]).toEqual([null, to])
    if (process.env.SHOT) { await page.waitForTimeout(500); await page.screenshot({ path: `/tmp/dir-${to.slice(0, 3).trim()}-${test.info().project.name}.png` }) }
    await sheet.getByRole('button', { name: 'Close' }).click()
    await expect(sheet).toHaveCount(0)
  }
  await page.locator('.page:not([inert]) .stophead').filter({ hasText: /^Free time|Free time11/ }).first().click()
  if (process.env.SHOT) { await page.waitForTimeout(500); await page.screenshot({ path: `/tmp/dir-none-${test.info().project.name}.png` }) }
  await sheet.getByRole('button', { name: 'Add address' }).click()
  await expect(sheet.getByRole('textbox').first()).toBeVisible()
})

test('the route can start and end at any stop, by tapping or dragging, and keeps to it when the day changes', async ({ page }) => {
  const names = ['Hotel breakfast', 'Museum of sample things', 'Market lunch', 'Old town', 'Dinner by the sea']
  const db = await fake(page, { items: stops(5).map((s, i) => Object.assign(s, { title: names[i], address: `${i + 1} Sample Street, Sampletown` })) })
  await page.goto(`trip/${TRIP}`)
  const row = page.locator('.page:not([inert]) .routerow')
  const sheet = page.getByRole('dialog')
  const through = async () => { const q = new URL((await row.getByRole('link').getAttribute('href'))!).searchParams; return [q.get('origin'), ...(q.get('waypoints')?.split('|') ?? []), q.get('destination')].map((s) => Number(s![0])) }
  expect(await through()).toEqual([1, 2, 3, 4, 5])
  await row.getByRole('button', { name: /^Whole day route/ }).click()
  await sheet.getByRole('list', { name: 'Pick the start' }).getByRole('button', { name: /^Museum/ }).click()
  await sheet.getByRole('list', { name: 'Pick the end' }).getByRole('button', { name: /^Old town/ }).click()
  await expect(sheet.getByRole('link', { name: /^Open 3 stops/ })).toBeVisible()
  await expect.poll(through).toEqual([2, 3, 4])
  await expect.poll(() => db.tables.day_routes?.length).toBe(1)
  if (process.env.SHOT) { await page.waitForTimeout(600); await page.screenshot({ path: `/tmp/pick-${test.info().project.name}.png` }) }

  // B, one stop down, and A can't pass it.
  const drag = async (n: number, rows: number) => {
    const box = (await sheet.locator('.grab').nth(n).boundingBox())!
    await page.mouse.move(box.x + 14, box.y + 14)
    await page.mouse.down()
    await page.mouse.move(box.x + 14, box.y + 14 + rows * 52, { steps: 6 })
    await page.mouse.up()
    await page.waitForTimeout(300)
  }
  await drag(1, 1)
  await expect.poll(through).toEqual([2, 3, 4, 5])
  await drag(1, -1)
  await drag(0, 4)
  await expect.poll(through).toEqual([3, 4])
  await drag(0, -1)
  await expect.poll(through).toEqual([2, 3, 4])
  // With a finger, the sheet stays put and doesn't scroll away from it.
  if (test.info().project.name === 'phone') {
    const touch = await page.context().newCDPSession(page)
    const box = (await sheet.locator('.grab').nth(1).boundingBox())!
    const send = (type: string, y: number) => touch.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: type === 'touchEnd' ? [] : [{ x: box.x + 14, y }] })
    await send('touchStart', box.y + 14)
    for (let n = 1; n <= 6; n++) await send('touchMove', box.y + 14 + n * 9)
    await send('touchEnd', 0)
    await expect.poll(through).toEqual([2, 3, 4, 5])
    await page.waitForTimeout(300)
    await drag(1, -1)
    await expect.poll(through).toEqual([2, 3, 4])
  }
  await sheet.getByRole('button', { name: 'Close' }).click()
  await expect(row).toContainText('Museum of sample things to Old town')
  if (process.env.SHOT) { await row.scrollIntoViewIfNeeded(); await page.waitForTimeout(400); await page.screenshot({ path: `/tmp/row-${test.info().project.name}.png` }) }

  // Kept after a fresh start, and followed when an event moves in between.
  db.tables.items![4]!.start_time = '11:30:00'
  await expect(sheet).toHaveCount(0)
  // The closed sheet takes its step out of the history, which would cut a reload short.
  await page.waitForFunction(() => !(history.state as { sheet?: number } | null)?.sheet)
  await page.reload()
  await expect.poll(through).toEqual([2, 3, 5, 4])
  await row.getByRole('button', { name: /^Day route/ }).click()
  await sheet.getByRole('button', { name: 'Whole day', exact: true }).click()
  await expect.poll(through).toEqual([1, 2, 3, 5, 4])
  await expect.poll(() => db.tables.day_routes!.length).toBe(0)
})
