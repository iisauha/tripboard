import { expect, test, type Page } from '@playwright/test'
import { cost, fake, flight, FRIEND, item, ME, share, trip, TRIP } from './fake.ts'

test.skip(({ isMobile }) => !isMobile, 'Phone sizes only')

// Everything that pokes out of the screen, or out of the card or sheet it sits in. Checks
// each element, because a page that hides its overflow would still cut the text off.
const spills = (page: Page) => page.evaluate(() => {
  const width = document.documentElement.clientWidth
  const name = (e: Element) => `${e.tagName.toLowerCase()}.${(e.getAttribute('class') ?? '').replaceAll(' ', '.')}`
  const found = new Set<string>()
  for (const e of document.querySelectorAll('body *')) {
    // The day strip, the days beside the open one and the city filter wait off screen on purpose. Covers are cropped on purpose.
    if (!e.checkVisibility({ visibilityProperty: true }) || e.matches('.track') || e.closest('svg, .cover, .days, .pills, .page[inert]')) continue
    const box = e.getBoundingClientRect()
    if (box.width < 2 || box.height < 2) continue
    if (box.right > width + 1 || box.left < -1) found.add(`${name(e)} spans ${Math.round(box.left)} to ${Math.round(box.right)} of ${width}`)
    const holder = e.matches('dialog') ? null : e.closest('.flightcard, .card, dialog')
    const edge = holder?.getBoundingClientRect()
    if (edge && (box.right > edge.right + 1 || box.left < edge.left - 1)) found.add(`${name(e)} leaves its ${name(holder!)}`)
    // Safari zooms in when a field with smaller text is tapped.
    if (e.matches('input:not([type=file], [type=radio], [type=checkbox]), select, textarea') && parseFloat(getComputedStyle(e).fontSize) < 16) found.add(`${name(e)} makes an iPhone zoom in`)
  }
  return [...found]
})
// The open day fills the card once its page has stopped.
const atRest = (page: Page) => expect.poll(() => page.locator('.page:not([inert])').evaluate((e) => Math.round(e.getBoundingClientRect().left - e.closest('.pages')!.getBoundingClientRect().left))).toBe(0)
const clean = async (page: Page, where: string) => expect(await spills(page), where).toEqual([])

// Lengths like the ones real trips have: long hotel names, checked flights, full addresses.
async function realTrip(page: Page) {
  const f = item({ kind: 'flight', title: 'JFK to BCN', day: '2030-06-03', start_time: '19:05:00' })
  const back = item({ kind: 'flight', title: 'BCN to JFK', day: '2030-06-11', start_time: '10:20:00' })
  const conn = item({ kind: 'flight', title: 'MAD to LIS', day: '2030-06-04', start_time: '12:20:00' })
  const hotel = item({ kind: 'lodging', title: 'Hotel Gran Sample Plaza Catalunya & Spa', day: '2030-06-04', start_time: '15:00:00', address: 'Carrer de la Diputació 246, Eixample, 08007 Barcelona, Spain', status: 'booked', notes: 'Confirmation needed at the desk. Breakfast from 7 to 10:30.' })
  const long = 'Meet the guide by the fountain in front of the main entrance and bring the printed voucher, then walk down through the old town'
  await fake(page, {
    trips: [trip({ title: 'Barcelona, Madrid and the Costa Brava', end_date: '2030-06-11', countries: ['ES', 'PT', 'FR'] })],
    items: [f, back, conn, hotel,
      item({ title: 'Basílica de la Sagrada Família with towers', day: '2030-06-04', start_time: '16:45:00', end_time: '18:15:00', reserved_time: '16:45:00', status: 'to_book', address: 'Carrer de Mallorca, 401, L’Eixample, 08013 Barcelona', notes: long, url: 'https://www.example.com/tours/barcelona/sagrada-familia-priority-access/d562-5674SAGRADA?mcid=56757&utm_source=share', links: ['https://tickets.example.org/en/barcelona/very/long/path/that/keeps/going'], cost_per_person: 129.5, currency: 'EUR', cost_estimated: true, travel_mode: 'transit', travel_minutes: 95, travel_note: 'Take the L2 from Passeig de Gràcia toward Badalona Pompeu Fabra', lat: 41.4, lng: 2.17 }),
      item({ title: 'Tapas crawl', day: '2030-06-04', start_time: '21:00:00', end_time: '00:30:00', travel_mode: 'walk', travel_minutes: 20, optional: true, lat: 41.38, lng: 2.18 }),
      item({ title: 'Museu Picasso', day: '2030-06-04', plan: 'B' }), item({ title: 'Montserrat day trip', day: null, notes: long })],
    flights: [
      flight(f.id, { flight_number: 'DL 168', from_airport: 'JFK', to_airport: 'BCN', to_time_zone: 'Europe/Madrid', departs_at: '2030-06-03T23:05:00Z', arrives_at: '2030-06-04T06:35:00Z', from_terminal: '4', to_terminal: '1', live_status: 'Expected', status_checked_at: '2029-12-27T19:54:00Z' }),
      flight(conn.id, { flight_number: 'IB3118', from_airport: 'MAD', to_airport: 'LIS', from_time_zone: 'Europe/Madrid', departs_at: '2030-06-04T10:20:00Z', arrives_at: '2030-06-04T11:40:00Z', from_terminal: '4S', to_terminal: '1', live_status: 'Delayed', status_checked_at: '2029-12-27T19:54:00Z', expected_departs_at: '2030-06-04T12:20:00Z', expected_arrives_at: '2030-06-04T13:40:00Z' }),
      flight(back.id, { flight_number: 'DL 169', from_airport: 'BCN', to_airport: 'JFK', from_time_zone: 'Europe/Madrid', to_time_zone: 'America/New_York', departs_at: '2030-06-11T08:20:00Z', arrives_at: '2030-06-11T17:15:00Z', live_status: 'CanceledUncertain', status_checked_at: '2029-12-27T19:54:00Z' })],
    trip_cities: ['Barcelona', 'San Sebastián / Donostia', 'Palma de Mallorca'].map((name, n) => ({ id: `c${n}`, trip_id: TRIP, name, position: n, time_zone: 'Europe/Madrid', arrive_on: `2030-06-0${4 + n * 2}`, leave_on: `2030-06-0${6 + n}` })),
    trip_lists: [{ id: 'l', trip_id: TRIP, title: 'Packing for the beach and the mountains', visibility: 'shared' }],
    list_items: [{ id: 'e', trip_id: TRIP, list_id: 'l', label: 'European plug adapters, two per person, plus the charging bricks', done: false }],
    documents: [{ id: 'd', trip_id: TRIP, item_id: f.id, kind: 'note', title: 'Boarding passes for both of us, Delta confirmation', visibility: 'private', body: long, created_by: ME, created_at: '2030-01-01T00:00:00Z' },
      { id: 'd2', trip_id: TRIP, item_id: f.id, kind: 'link', title: 'Boarding passes for both of us, Delta confirmation', visibility: 'shared', url: 'https://www.example.com', created_by: ME, created_at: '2030-01-02T00:00:00Z' }],
    journal_entries: [{ id: 'j', trip_id: TRIP, day: '2030-06-03', body: long, visibility: 'shared', user_id: ME }],
    expenses: [
      cost('Dinner at the restaurant on the harbor', 1284.55, [share(FRIEND, 642.28), share(ME, 642.27, 1284.55)], { category: 'food', currency: 'EUR', home_rate: 1.0862 }),
      cost('Hotel Gran Sample Plaza Catalunya & Spa', 12480.5, [share(FRIEND, 8736.35, 6000, 70), share(ME, 3744.15, 6480.5, 30)], { split_by: 'percent', settled: true }),
      cost('Train', 80, [share(FRIEND, 40, 40), share(ME, 40, 40)], { charged: false }),
      cost('Paid back', 20, [share(ME, 20), share(FRIEND, 0, 20)], { category: 'payment', split_by: 'amount' })],
    option_groups: [{ id: 'g', trip_id: TRIP, title: 'Which cooking class on Thursday evening?', day: '2030-06-06', start_time: '19:00:00', chosen_item_id: null }],
  })
}

// Playwright has no keyboard, so this one covers the bottom of the screen the way an iPhone's does:
// only visualViewport hears about it, a moment after a field is focused, and its height varies.
// A field that is hidden when it gets focus is what makes Safari push the page, so those are kept.
const COVERED = 396 / 874
const TYPABLE = 'textarea:read-write, input:read-write:not([type=checkbox], [type=radio], [type=file], [type=date], [type=time], [type=datetime-local])'
const keyboard = (page: Page) => page.addInitScript(([part, typable]) => {
  const pushes: string[] = []
  let height = 0
  Object.assign(window, { pushes })
  Object.defineProperty(visualViewport!, 'height', { get: () => window.innerHeight - height })
  const cover = (px: number) => { height = px; visualViewport!.dispatchEvent(new Event('resize')) }
  window.addEventListener('focus', (e) => {
    const field = e.target
    if (!(field instanceof HTMLElement) || !field.matches(typable)) return
    const full = Math.round(window.innerHeight * part)
    if (field.getBoundingClientRect().bottom > window.innerHeight - full) pushes.push(field.getAttribute('name') ?? field.ariaLabel ?? field.id)
    setTimeout(() => cover(full - 44), 40)
    setTimeout(() => cover(full), 80)
  }, true)
  window.addEventListener('blur', () => setTimeout(() => { if (!document.activeElement?.matches(typable)) cover(0) }, 40), true)
}, [COVERED, TYPABLE] as const)

// Types in every field of the open sheet that has not been tried yet.
const tried = new Set<string>()
async function steady(page: Page, where: string) {
  const sheet = page.getByRole('dialog').last()
  const { height } = page.viewportSize()!
  const tall = () => sheet.evaluate((e) => e.getBoundingClientRect().height / window.innerHeight)
  // A sheet that opens with the keypad up is measured with it put away. Typing is measured below.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await expect.poll(tall, `${where} leaves a quarter of the screen`).toBeLessThanOrEqual(.751)
  const fields = sheet.locator(TYPABLE).filter({ visible: true })
  for (let n = 0; n < await fields.count(); n++) {
    const field = fields.nth(n)
    const name = await field.evaluate((e: HTMLInputElement) => `${e.closest('dialog')!.ariaLabel} ${e.name || e.ariaLabel || e.labels?.[0]?.textContent}`)
    if (tried.has(`${height} ${name}`)) continue
    tried.add(`${height} ${name}`)
    await field.tap()
    await expect(field, `${where}, ${name}`).toBeFocused()
    await page.waitForTimeout(100)
    const seen = await field.evaluate(async (e: HTMLInputElement) => {
      const sheet = e.closest('dialog')!
      const places = new Set<string>()
      const look = () => places.add([sheet, e, sheet.querySelector('header')!].map((x) => x.getBoundingClientRect()).map((r) => `${Math.round(r.top)} ${Math.round(r.height)}`).join())
      look()
      for (const letter of 'abc123') {
        document.execCommand('insertText', false, letter)
        await new Promise(requestAnimationFrame)
        look()
      }
      visualViewport!.dispatchEvent(new Event('resize')) // the word suggestions come and go
      await new Promise(requestAnimationFrame)
      look()
      const box = e.getBoundingClientRect()
      return { places: [...places], top: box.top - sheet.querySelector('header')!.getBoundingClientRect().bottom, bottom: visualViewport!.height - box.bottom, reach: sheet.getBoundingClientRect().bottom - window.innerHeight, scrolled: window.scrollY }
    })
    expect(seen.places, `${where}, ${name} stays put`).toHaveLength(1)
    expect(seen.top, `${where}, ${name} is below the title, with its label`).toBeGreaterThanOrEqual(await field.getAttribute('aria-label') ? 0 : 15)
    if ((await field.boundingBox())!.height < 60) expect(seen.bottom, `${where}, ${name} is above the keyboard`).toBeGreaterThanOrEqual(0)
    expect(Math.abs(seen.reach), `${where} reaches behind the keyboard`).toBeLessThanOrEqual(1)
    if (height > 600) expect(await tall(), `${where} while typing`).toBeLessThanOrEqual(.751)
  }
  expect(await page.evaluate(() => (window as unknown as { pushes: string[] }).pushes.splice(0)), `${where} never focuses a hidden field`).toEqual([])
}

for (const [width, height] of [[320, 568], [375, 667], [393, 852], [430, 932]] as const) {
  test(`nothing spills off a phone ${width} wide, on any tab or sheet, and typing moves nothing`, async ({ page, isMobile }) => {
    test.setTimeout(180_000)
    await page.setViewportSize({ width, height })
    if (isMobile) await keyboard(page)
    await realTrip(page)
    await page.goto('')
    await expect(page.locator('.trips strong')).toBeVisible()
    await clean(page, 'Your trips')
    await page.getByRole('button', { name: 'New trip' }).click()
    await clean(page, 'New trip')
    if (isMobile) await steady(page, 'New trip')

    const opened = new Set<string>()
    for (const [tab, day] of [['Itinerary', 'Tuesday, Jun 4'], ['Itinerary', 'Monday, Jun 3'], ['Itinerary', 'Wednesday, Jun 5'], ['Costs'], ['Documents']] as const) {
      await page.goto(`trip/${TRIP}?tab=${tab === 'Itinerary' ? 'plan' : tab.toLowerCase()}`)
      await expect(page.locator('.tabpanel:not([hidden]) .card').first()).toBeVisible()
      if (tab === 'Itinerary') {
        await page.getByRole('button', { name: day!, exact: true }).click()
        if (day === 'Tuesday, Jun 4') await expect(page.locator('.page:not([inert])').getByText('Now leaves')).toBeVisible()
        await atRest(page)
      }
      await clean(page, tab)
      // Then every sheet the tab can open. The trip's own buttons are the same on each tab.
      const area = tab === 'Itinerary' ? page.locator('main') : page.locator('.tabpanel:not([hidden])')
      const names = await area.getByRole('button').evaluateAll((all) => all.filter((e) => e.checkVisibility() && !e.closest('[inert]')).map((e) => e.getAttribute('aria-label') ?? e.textContent!.trim()))
      for (const name of new Set(names)) {
        if (opened.has(`${tab} ${name}`)) continue
        opened.add(`${tab} ${name}`)
        if (/^(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day,|^(Export|Print|Check status|Dismiss|Add:|Update:)|^(Itinerary|Costs|Documents)$/.test(name)) continue
        const button = page.getByRole('button', { name, exact: true }).and(page.locator('button:not([inert] *)')).first()
        if (!await button.isVisible()) continue
        await button.click()
        const sheet = page.getByRole('dialog')
        if (!await sheet.count()) continue
        await sheet.locator('details').evaluateAll((all) => all.forEach((e) => { (e as HTMLDetailsElement).open = true }))
        await clean(page, `${tab}, ${name}`)
        if (isMobile) {
          await steady(page, `${tab}, ${name}`)
          const edit = sheet.getByRole('button', { name: 'Edit', exact: true })
          if (await edit.count() === 1) {
            await edit.click()
            await sheet.last().locator('details').evaluateAll((all) => all.forEach((e) => { (e as HTMLDetailsElement).open = true }))
            await clean(page, `${tab}, ${name}, Edit`)
            await steady(page, `${tab}, ${name}, Edit`)
          }
        }
        for (let open = await sheet.count(); open; open--) {
          await sheet.last().getByRole('button', { name: 'Close', exact: true }).click()
          await expect(sheet).toHaveCount(open - 1)
        }
        await page.waitForFunction(() => !(history.state as { sheet?: boolean } | null)?.sheet)
      }
    }
  })
}

// The screens one more tap inside a sheet, which the test above doesn't reach.
for (const [width, height] of [[320, 568], [393, 852]] as const) {
  test(`the screens inside sheets fit a phone ${width} wide too`, async ({ page, isMobile }) => {
    test.setTimeout(120_000)
    await page.setViewportSize({ width, height })
    if (isMobile) await keyboard(page)
    await realTrip(page)
    const sheet = page.getByRole('dialog')
    const look = async (where: string) => { await clean(page, where); if (isMobile) await steady(page, where) }
    const visit = async (opener: string, path: (string | RegExp)[]) => {
      await page.getByRole('button', { name: opener, exact: true }).click()
      for (const name of path) await sheet.last().getByRole('button', { name }).first().click()
      await look(`${opener}, ${path.join(', ')}`)
      for (let open = await sheet.count(); open; open--) {
        await sheet.last().getByRole('button', { name: 'Close', exact: true }).click()
        await expect(sheet).toHaveCount(open - 1)
      }
      await page.waitForFunction(() => !(history.state as { sheet?: boolean } | null)?.sheet)
    }
    await page.goto(`trip/${TRIP}`)
    for (const path of [[/^Cover photo/], [/^Name/], [/^Dates/], [/^Delete trip/], [/^Places/], [/^Places/, 'Add place'], [/^Places/, /Barcelona/], [/^People/], [/^People/, 'Invite someone']]) await visit('Edit trip', path)
    await page.goto(`trip/${TRIP}?tab=documents`)
    await visit('Add document', ['Link'])
    await visit('Add document', ['Note'])
    await page.getByRole('button', { name: 'Add document', exact: true }).click()
    const chooser = page.waitForEvent('filechooser')
    await sheet.getByRole('button', { name: 'Photo or PDF' }).click()
    await (await chooser).setFiles({ name: 'a very long name for the tickets of the whole family for the castle.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-') })
    await look('Add file')
  })
}

test('there are three tabs, and a place without a day waits under the itinerary', async ({ page }) => {
  await realTrip(page)
  // An old link to a tab that is gone opens the itinerary.
  await page.goto(`trip/${TRIP}?tab=ideas`)
  await expect(page.locator('.tabbar').getByRole('button')).toHaveText(['Itinerary', 'Costs', 'Documents'])
  await expect(page.getByRole('button', { name: /Montserrat day trip/ })).toBeHidden()
  await page.getByText('No day yet').click()
  await page.getByRole('button', { name: /Montserrat day trip/ }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

test('list rows are all the same height, however long the names are', async ({ page }) => {
  await realTrip(page)
  await page.goto(`trip/${TRIP}?tab=documents`)
  const rows = page.locator('.tabpanel:not([hidden]) .card').filter({ hasText: /^(Documents|Lists)/ }).locator('ul > li > button')
  await expect(rows.filter({ hasText: 'Boarding passes' })).toBeVisible()
  await expect(rows.filter({ hasText: 'Packing' })).toBeVisible()
  expect(new Set(await rows.evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().height))))).toEqual(new Set([56]))
})

test('every event is one row of the same height, shown once, and opens on tap', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await realTrip(page)
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: 'Tuesday, Jun 4', exact: true }).click()
  await expect(page.locator('.page:not([inert])').getByText('Now leaves')).toBeVisible()
  await atRest(page)
  await expect(page.locator('.page:not([inert])').getByText(/^Getting from/).first()).toBeVisible() // rides load after the plan does
  const heights = await page.locator('.timeline > li').evaluateAll((all) => all.map((e) => e.getBoundingClientRect().height))
  expect(heights.length).toBeGreaterThan(8)
  expect(new Set(heights.map(Math.round))).toEqual(new Set([56]))
  await expect(page.locator('.page:not([inert])').getByText(/Fly to Lisbon/)).toHaveCount(1)
  // Nothing of a flight sits outside its row until it's tapped.
  await expect(page.locator('.flightcard')).toHaveCount(0)

  await page.getByRole('button', { name: /^Basílica/ }).click()
  const sheet = page.getByRole('dialog')
  for (const text of [/4:45 PM to 6:15 PM/, /^Notes$/, 'tickets.example.org']) await expect(sheet.getByText(text)).toBeVisible()
  // What it costs is in Costs, and nothing asks to book it.
  await expect(sheet.getByText(/129|book/i)).toHaveCount(0)
})

test('the date strip shows whole dates edge to edge, and the card fits each day', async ({ page }) => {
  await realTrip(page)
  await page.goto(`trip/${TRIP}`)
  const card = page.locator('.itinerary')
  for (const width of [320, 375, 402, 440]) {
    await page.setViewportSize({ width, height: 800 })
    for (const name of ['Monday, Jun 3', 'Tuesday, Jun 4', 'Friday, Jun 7', 'Tuesday, Jun 11']) {
      const button = page.locator('.days').getByRole('button', { name, exact: true })
      await button.evaluate((e) => (e as HTMLElement).click())
      await expect(button).toHaveAttribute('aria-pressed', 'true')
      await atRest(page)
      // No date is cut by either edge, and the outer ones touch both.
      await expect.poll(() => page.locator('.days').evaluate((strip) => {
        const box = strip.getBoundingClientRect()
        const seen = [...strip.querySelectorAll('button')].map((e) => e.getBoundingClientRect()).filter((e) => e.right > box.left + 1 && e.left < box.right - 1)
        return Math.max(Math.abs(seen[0]!.left - box.left), Math.abs(seen.at(-1)!.right - box.right)) < 1.5 && Math.min(...seen.map((e) => e.width)) >= 44
      }), `${width}, ${name}`).toBe(true)
      // Nothing but the card's own edge under the day.
      await expect.poll(() => card.evaluate((e) => Math.round(e.getBoundingClientRect().bottom - e.querySelector('.page:not([inert])')!.getBoundingClientRect().bottom)), `${width}, ${name}`).toBeLessThanOrEqual(5)
      await expect(page.locator('.dots .on')).toHaveCount(1)
    }
  }
})

// Sizes are what an installed app gets: the screen without its status bar, and the bar at the bottom.
for (const [name, width, height, bottom] of [['iPhone Pro Max', 440, 894, 34], ['iPhone Pro', 402, 812, 34], ['iPhone', 390, 797, 34], ['iPhone mini', 375, 762, 34], ['iPhone SE', 375, 647, 0]] as const)
  test(`a full stay fits its popup without scrolling on ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    const stay = item({ title: 'Casa Azul', kind: 'lodging', day: '2030-06-03', end_day: '2030-06-06', bags_time: '09:45:00', start_time: '15:00:00', end_time: '12:00:00', address: 'Carrer de la Sample Llarga 279, 08000 Sampletown del Mar, Spain', links: ['https://www.airbnb.com/rooms/1'] })
    await fake(page, { items: [stay], documents: [{ id: 'd', trip_id: TRIP, item_id: stay.id, kind: 'file', title: 'Casa Azul booking', visibility: 'shared', mime_type: 'application/pdf', path: 'x/d', created_by: ME, created_at: '2030-01-01T00:00:00Z' }] })
    await page.goto(`trip/${TRIP}`)
    await page.evaluate((px) => document.documentElement.style.setProperty('--bottom', px), `${bottom}px`)
    await page.getByRole('button', { name: /Casa Azul/ }).first().click()
    const sheet = page.getByRole('dialog')
    await expect(sheet.getByRole('listitem')).toHaveCount(6)
    const seen = await sheet.evaluate((e) => ({ over: e.scrollHeight - e.clientHeight, share: e.clientHeight / innerHeight,
      taps: Math.min(...[...e.querySelectorAll('.lines button, .lines a, .bits button, .actions > *')].map((b) => b.getBoundingClientRect().height)) }))
    expect(seen.over, 'nothing to scroll').toBeLessThanOrEqual(0)
    expect(seen.share).toBeLessThanOrEqual(.751)
    expect(seen.taps, 'easy to tap').toBeGreaterThanOrEqual(43.9)
  })

// iOS 26 blurs the top of an installed app unless this strip is there. Only a real iPhone shows
// the blur, so this checks what the system looks for: 4px down in the middle, in front of everything.
test('an installed app has the strip that keeps the system from blurring its top', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Phones only')
  await page.route(/\.css/, async (r) => { const file = await r.fetch(); await r.fulfill({ response: file, body: (await file.text()).replace(/\(display-mode: ?standalone\)/g, '(min-width:1px)') }) })
  await fake(page, { items: Array.from({ length: 9 }, (_, i) => item({ title: `Stop ${i}`, start_time: `1${i}:00:00` })) })
  const strip = () => page.evaluate(() => {
    const e = document.querySelector<HTMLElement>('.statusband')!
    const style = getComputedStyle(e), box = e.getBoundingClientRect()
    e.style.pointerEvents = 'auto' // The system looks past this setting.
    const front = document.elementFromPoint(innerWidth / 2, 4) === e
    e.style.pointerEvents = ''
    return { front, fixed: style.position, color: style.backgroundColor, taps: style.pointerEvents, paints: style.backgroundClip, wide: box.width === innerWidth, tall: box.height > 10, top: box.top }
  })
  const good = { front: true, fixed: 'fixed', color: 'rgb(18, 47, 56)', taps: 'none', paints: 'text', wide: true, tall: true, top: 0 }
  for (const path of ['', `trip/${TRIP}`, `trip/${TRIP}?tab=costs`, `trip/${TRIP}?tab=documents`]) {
    await page.goto(path)
    await expect(page.locator('.trip, .home').first()).toBeVisible()
    expect(await strip(), path).toEqual(good)
    await expect(page.locator('meta[name=apple-mobile-web-app-status-bar-style]')).toHaveCount(0)
  }
  await page.goto(`trip/${TRIP}`)
  await expect(page.getByRole('button', { name: /^Stop 3/ }).first()).toBeVisible()
  await page.mouse.wheel(0, 500)
  await expect(page.locator('.topbar')).toHaveAttribute('data-shown', 'true')
  expect(await strip(), 'scrolled').toEqual(good)
})

test('an icon added earlier shows nothing where the system blurs', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Phones only')
  await page.setViewportSize({ width: 390, height: 844 })
  const devtools = await page.context().newCDPSession(page)
  await devtools.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 62, bottom: 34 } })
  await page.route(/\.css/, async (r) => { const file = await r.fetch(); await r.fulfill({ response: file, body: (await file.text()).replace(/\(display-mode: ?standalone\)/g, '(min-width:1px)') }) })
  await fake(page, { items: Array.from({ length: 9 }, (_, i) => item({ title: `Stop ${i}`, start_time: `1${i}:00:00` })) })
  // One color across the whole top, whatever is behind it.
  const plain = async (name: string) => {
    const png = (await page.screenshot({ clip: { x: 0, y: 0, width: 390, height: 88 }, ...(process.env.SHOTS ? { path: `${process.env.SHOTS}/${name}-top.png` } : {}) })).toString('base64')
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` })
    const colors = await page.evaluate(async (data) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
      const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d')!
      canvas.drawImage(image, 0, 0)
      const { data: px } = canvas.getImageData(0, 0, image.width, image.height)
      const seen = new Set<string>()
      for (let i = 0; i < px.length; i += 4) seen.add(`${px[i]},${px[i + 1]},${px[i + 2]}`)
      return [...seen]
    }, png)
    expect(colors, name).toEqual(['18,47,56'])
  }
  await page.goto(`trip/${TRIP}`)
  await expect(page.getByRole('button', { name: /^Stop 3/ }).first()).toBeVisible()
  await plain('itinerary')
  for (const by of [120, 120, 300]) { await page.mouse.wheel(0, by); await page.waitForTimeout(500); await plain(`scrolled${by}`) }
  await page.goto(`trip/${TRIP}?tab=costs`)
  await expect(page.locator('.topbar')).toHaveAttribute('data-shown', 'true')
  await page.waitForTimeout(400)
  await plain('costs')
  await page.goto('')
  await expect(page.locator('.home')).toBeVisible()
  await plain('home')
})
