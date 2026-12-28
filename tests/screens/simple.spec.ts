import { expect, test, type Page } from '@playwright/test'
import { fake, item, ME, trip, TRIP } from './fake.ts'

const sheet = (page: Page) => page.getByRole('dialog')

const btn = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })
const pdf = { name: 'castle-tickets.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-') }
async function pick(page: Page, name: string, file: { name: string; mimeType: string; buffer: Buffer }) {
  const chooser = page.waitForEvent('filechooser')
  await btn(page, name).click()
  await (await chooser).setFiles(file)
}

test('a trip needs only a place and dates, and is named after its places', async ({ page }) => {
  const db = await fake(page, { trips: [] })
  await page.goto('')
  await btn(page, 'New trip').click()
  await btn(page, 'Create trip').click()
  await expect(sheet(page).getByRole('alert')).toHaveText('Type at least one place.')
  await page.getByLabel('Where to').fill('Rome, Oslo, Bergen')
  await page.getByLabel('First day').fill('2030-07-02')
  await page.getByLabel('Last day').fill('2030-07-01')
  await btn(page, 'Create trip').click()
  await expect(sheet(page).getByRole('alert')).toHaveText('The last day is before the first.')
  expect(db.writes).toEqual([])
  await page.getByLabel('First day').fill('2030-07-01')
  await page.getByLabel('Last day').fill('2030-07-02')
  await btn(page, 'Create trip').click()
  await expect(page.getByRole('heading', { name: 'Rome, Oslo and Bergen' })).toBeVisible()
  expect(db.tables.trip_cities!.map((c) => c.name)).toEqual(['Rome', 'Oslo', 'Bergen'])
})

test('only the next trip counts down, and finished trips wait behind a row', async ({ page }) => {
  await fake(page, { trips: [trip({ id: 'old', title: 'Lake weekend', start_date: '2020-07-01', end_date: '2020-07-03' }), trip(), trip({ id: 'later', title: 'Island hop', start_date: '2031-07-01', end_date: '2031-07-03' })] })
  await page.goto('')
  await expect(page.getByRole('link', { name: /Sample trip/ })).toContainText(/In \d+ days, Jun 3 to Jun 6/)
  await expect(page.getByRole('link', { name: /Island hop/ })).toHaveText('Island hopJul 1 to Jul 3')
  await expect(page.getByRole('link', { name: /Lake weekend/ })).toHaveCount(0)
  await page.getByText('Past trips').click()
  await expect(page.getByRole('link', { name: /Lake weekend/ })).toBeVisible()
})

test('a trip name sits in the middle of its photo, short or long, with no flags', async ({ page }) => {
  const names = ['Rome', 'Sample trip', 'A long summer holiday through many towns and villages by the sea with everyone we know']
  await fake(page, { trips: names.map((title, n) => trip({ id: `t${n}`, title, countries: ['PT', 'IT'] })) })
  await page.goto('')
  await expect(page.locator('.trips a')).toHaveCount(3)
  const off = await page.locator('.trips a').evaluateAll((all) => all.map((card) => {
    const words = card.querySelector('strong')!.parentElement!, a = card.getBoundingClientRect()
    const top = words.firstElementChild!.getBoundingClientRect(), end = words.lastElementChild!.getBoundingClientRect()
    return [top.left + top.width / 2 - a.left - a.width / 2, (top.top + end.bottom) / 2 - a.top - a.height / 2]
  }))
  for (const [x, y] of off) { expect(Math.abs(x!)).toBeLessThanOrEqual(1); expect(Math.abs(y!)).toBeLessThanOrEqual(1) }
  await expect(page.getByRole('img', { name: /Portugal|Italy/ })).toHaveCount(0)
})

test('trip settings change one thing at a time and leave the rest alone', async ({ page }) => {
  const db = await fake(page, { trips: [trip({ countries: ['PT'] })], items: [item({ day: '2030-06-06' })] })
  await page.goto(`trip/${TRIP}`)
  await btn(page, 'Edit trip').click()
  await sheet(page).getByRole('button', { name: /^Name/ }).click()
  await page.getByLabel('Trip name').fill('Long weekend')
  await btn(page, 'Save').click()
  await expect(sheet(page).getByRole('button', { name: 'Name Long weekend' })).toBeVisible()
  await sheet(page).getByRole('button', { name: /^Dates/ }).click()
  await page.getByLabel('Last day').fill('2030-06-05')
  await btn(page, 'Save').click()
  await expect(sheet(page).getByRole('alert')).toHaveText('1 plan falls outside these dates. Move or delete it first.')
  await page.getByLabel('Last day').fill('2030-06-07')
  await btn(page, 'Save').click()
  await expect(sheet(page).getByRole('button', { name: 'Dates Jun 3 to Jun 7' })).toBeVisible()
  expect(db.writes.map((w) => w.body)).toEqual([{ title: 'Long weekend' }, { start_date: '2030-06-03', end_date: '2030-06-07' }])
})

test('places are added and changed from their own list', async ({ page }) => {
  const db = await fake(page, { trip_cities: [] })
  await page.goto(`trip/${TRIP}`)
  await btn(page, 'Edit trip').click()
  await sheet(page).getByRole('button', { name: /^Places/ }).click()
  await sheet(page).getByLabel('City, region or country').fill('Rome')
  await btn(page, 'Add place').click()
  await sheet(page).getByRole('button', { name: 'Rome Jun 3 to Jun 6' }).click()
  await page.getByLabel('Leave').fill('2030-06-04')
  await btn(page, 'Save').click()
  await expect(sheet(page).getByRole('button', { name: 'Rome Jun 3 to Jun 4' })).toBeVisible()
  expect(db.tables.trip_cities).toMatchObject([{ name: 'Rome', time_zone: 'Europe/Rome', arrive_on: '2030-06-03', leave_on: '2030-06-04' }])
})

test('a file is private and for the whole trip until changed, and sharing it later is one tap', async ({ page }) => {
  const m = item({ title: 'Museum' })
  const db = await fake(page, { items: [m] })
  await page.goto(`trip/${TRIP}?tab=documents`)
  await btn(page, 'Add document').click()
  await pick(page, 'Photo or PDF', pdf)
  await expect(sheet(page).getByLabel('Name')).toHaveValue('castle-tickets')
  await btn(page, 'Save file').click()
  await expect(sheet(page)).toHaveCount(0)
  await btn(page, 'Add document').click()
  await pick(page, 'Photo or PDF', { ...pdf, name: 'IMG_2041.pdf' })
  await sheet(page).getByLabel('For').selectOption('Museum')
  await sheet(page).getByLabel('Who sees it').selectOption('Everyone')
  await sheet(page).getByLabel('Name').fill('Museum tickets')
  await btn(page, 'Save file').click()
  await expect(sheet(page)).toHaveCount(0)
  expect(db.tables.documents).toMatchObject([{ title: 'castle-tickets', visibility: 'private', item_id: null }, { title: 'Museum tickets', visibility: 'shared', item_id: m.id }])
})

test('a note takes its name from its first line, and its author can share it later', async ({ page }) => {
  const db = await fake(page)
  await page.goto(`trip/${TRIP}?tab=documents`)
  await btn(page, 'Add document').click()
  await btn(page, 'Note').click()
  await sheet(page).getByRole('textbox', { name: 'Note' }).fill('House wifi\nNetwork Sample')
  await btn(page, 'Save note').click()
  await expect(sheet(page)).toHaveCount(0)
  expect(db.tables.documents).toMatchObject([{ title: 'House wifi', body: 'House wifi\nNetwork Sample', visibility: 'private' }])
  await page.getByRole('button', { name: /^House wifi/ }).click()
  await sheet(page).getByLabel('Who sees it').selectOption('Everyone')
  await expect.poll(() => db.tables.documents![0]!.visibility).toBe('shared')
})

test('an event takes a file, a link and notes, each in one step', async ({ page }) => {
  const m = item({ title: 'Museum' })
  const db = await fake(page, { items: [m] })
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: /Museum/ }).first().click()
  const last = sheet(page).last()
  await pick(page, 'Add file', { ...pdf, name: 'IMG_2041.pdf' })
  await expect(last.getByLabel('Name')).toHaveValue('Museum') // not "IMG_2041"
  await btn(page, 'Save file').click()
  await expect(sheet(page)).toHaveCount(1)
  await btn(page, 'Add link').click()
  await page.getByLabel('Paste a link').fill('not a link')
  await btn(page, 'Save link').click()
  await expect(last.getByRole('alert')).toHaveText("That doesn't look like a link.")
  await page.getByLabel('Paste a link').fill('Look at this https://www.viator.com/tours/1')
  await btn(page, 'Save link').click()
  await expect(sheet(page)).toHaveCount(1)
  await btn(page, 'Add notes').click()
  await last.getByLabel('Notes').fill('Meet at the north gate')
  await btn(page, 'Save').click()
  await expect(sheet(page)).toHaveCount(1)
  expect(db.tables.documents).toMatchObject([
    { kind: 'file', visibility: 'private', item_id: m.id }, { kind: 'link', title: 'Viator', url: 'https://www.viator.com/tours/1', visibility: 'shared', item_id: m.id },
    { kind: 'note', title: 'Meet at the north gate', visibility: 'shared', item_id: m.id }])
  await btn(page, 'Viator').click()
  await expect(last.getByRole('link', { name: 'Open link' })).toHaveAttribute('href', 'https://www.viator.com/tours/1')
  await last.getByRole('button', { name: 'Delete', exact: true }).click()
  await btn(page, 'Tap again to delete').click()
  await expect(sheet(page)).toHaveCount(1)
  expect(db.tables.documents).toHaveLength(2)
})

test('a list shows what is left, keeps what is done at the end, and is edited on request', async ({ page }) => {
  const entry = (id: string, done: boolean) => ({ id, trip_id: TRIP, list_id: 'l', label: id, done, created_at: id })
  const db = await fake(page, { trip_lists: [{ id: 'l', trip_id: TRIP, title: 'Bag', visibility: 'shared', created_by: ME }], list_items: [entry('Coat', true), entry('Shoes', false)] })
  await page.goto(`trip/${TRIP}?tab=documents`)
  await page.getByRole('button', { name: 'Bag 1 left' }).click()
  await expect(sheet(page).getByRole('listitem')).toHaveText(['Shoes', 'Coat'])
  db.delay = 300 // the tick is still saving when Return is pressed
  await page.getByLabel('Shoes').click()
  await expect(page.getByLabel('Shoes')).toBeChecked()
  await page.getByLabel('Add something').fill('Hat')
  await page.getByLabel('Add something').press('Enter')
  await expect(page.getByLabel('Hat')).toBeVisible()
  db.delay = 0
  await expect(page.getByRole('button', { name: /^Remove/ })).toHaveCount(0)
  await btn(page, 'Edit list').click()
  await btn(page, 'Remove Coat').click()
  await expect.poll(() => db.tables.list_items!.map((e) => e.label)).toEqual(['Shoes', 'Hat'])
  await expect(btn(page, 'Delete list')).toBeVisible()
})

test("an event's files come last, under their own heading", async ({ page }) => {
  const stay = item({ title: 'Casa Azul', kind: 'lodging', day: '2030-06-03', end_day: '2030-06-05', notes: 'Drop off bags only', links: ['https://www.airbnb.com/rooms/1'] })
  const doc = (id: string, kind: string, title: string, over = {}) => ({ id, trip_id: TRIP, item_id: stay.id, kind, title, visibility: 'shared', url: null, body: null, mime_type: null, path: null, created_by: ME, created_at: id, ...over })
  await fake(page, { items: [stay], documents: [
    doc('1', 'file', 'Booking confirmation for a stay with a very long name', { mime_type: 'application/pdf', path: 'x/1' }), doc('2', 'file', 'Front door', { mime_type: 'image/jpeg', path: 'x/2' }), doc('3', 'note', 'Ring twice', { body: 'Ring twice' })] })
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: /Casa Azul/ }).first().click()
  await expect(sheet(page).getByRole('listitem')).toHaveText([/^Check in/, /^Check out/, 'Airbnb', /^Booking confirmation.*PDF$/, 'Front doorPhoto'])
  const files = sheet(page).locator('section', { has: page.getByRole('heading', { name: 'Attached files' }) })
  await expect(files.getByRole('listitem')).toHaveCount(2)
  // Links, then notes, then files.
  await expect(sheet(page).getByRole('heading', { level: 3 })).toHaveText(['Notes', 'Attached files'])
  await expect(btn(page, 'Ring twice')).toBeVisible()
  const left = (at: string) => sheet(page).locator(at).evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().left)))
  expect(new Set(await left('.eventnotes button span')).size, 'notes line up on the left').toBe(1)
  await expect(btn(page, 'Drop off bags only')).toBeVisible()
  await expect(btn(page, 'Add notes')).toHaveCount(0)
  await files.getByRole('button', { name: /Front door/ }).click()
  await expect(page.getByRole('dialog', { name: 'Front door' })).toBeVisible()
})

test("an event's notes stay on the event and out of Documents", async ({ page }) => {
  const m = item({ title: 'Museum' })
  const note = (id: string, title: string, over = {}) => ({ id, trip_id: TRIP, item_id: null, kind: 'note', title, body: title, visibility: 'shared', url: null, mime_type: null, path: null, created_by: ME, created_at: id, ...over })
  const db = await fake(page, { items: [m], documents: [note('1', 'Meet at the gate', { item_id: m.id }), note('2', 'Ask for Sam', { item_id: m.id, visibility: 'private' }), note('3', 'House wifi'),
    // Its event is gone, so it must not disappear with it.
    note('4', 'Left behind', { item_id: 'gone' })] })
  await page.goto(`trip/${TRIP}?tab=documents`)
  const card = page.locator('.card', { has: page.getByRole('heading', { name: 'Documents' }) })
  await expect(card.getByRole('listitem')).toHaveText([/^House wifi/, /^Left behind/])
  // A note added here is for the whole trip.
  await btn(page, 'Add document').click()
  await btn(page, 'Note').click()
  await expect(sheet(page).getByLabel('Note')).toBeVisible()
  await expect(sheet(page).getByLabel('For')).toHaveCount(0)
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: /^Museum/ }).click()
  await page.getByRole('button', { name: /^Ask for Sam/ }).click()
  const open = page.getByRole('dialog', { name: 'Notes', exact: true })
  await expect(open.getByLabel('Who sees it')).toHaveValue('private')
  await open.getByLabel('Notes').fill('Ask for Sam\nAt the side door')
  await btn(page, 'Save').click()
  await expect(open).toHaveCount(0)
  // Rewriting it keeps it private, and leaves the shared one alone.
  expect(db.tables.documents).toMatchObject([{ body: 'Meet at the gate', visibility: 'shared' }, { title: 'Ask for Sam', body: 'Ask for Sam\nAt the side door', visibility: 'private' }, {}, {}])
  // Emptied, it is gone.
  await btn(page, 'Meet at the gate').click()
  await open.getByLabel('Notes').fill('')
  await btn(page, 'Save').click()
  await expect(open).toHaveCount(0)
  expect(db.tables.documents!.map((d) => d.id)).toEqual(['2', '3', '4'])
})

test('a new list starts filled in, and shared', async ({ page }) => {
  const db = await fake(page)
  await page.goto(`trip/${TRIP}?tab=documents`)
  await btn(page, 'New list').click()
  await btn(page, 'Create list').click()
  await expect(page.getByRole('dialog', { name: 'Packing' }).getByLabel('Water bottle')).toBeAttached()
  expect(db.tables.trip_lists).toMatchObject([{ title: 'Packing', visibility: 'shared' }])
})

test('a new list opens without stepping back in the history, which could close it', async ({ page }) => {
  await page.addInitScript(() => {
    const steps: number[] = []
    Object.assign(window, { steps })
    const go = history.go.bind(history)
    history.go = (n) => { steps.push(n ?? 0); go(n) }
  })
  const db = await fake(page)
  await page.goto(`trip/${TRIP}?tab=documents`)
  await btn(page, 'New list').click()
  db.delay = 150
  await btn(page, 'Create list').click()
  const list = page.getByRole('dialog', { name: 'Packing' })
  await expect(list.getByLabel('Water bottle')).toBeAttached()
  expect(await page.evaluate(() => (window as unknown as { steps: number[] }).steps)).toEqual([])
  await page.goBack()
  await expect(list).toHaveCount(0)
  await expect(btn(page, 'New list')).toBeVisible()
})

test('an invite is made once for the chosen role, and copied', async ({ page, isMobile }) => {
  await page.addInitScript(() => {
    const copied: string[] = []
    Object.assign(window, { copied })
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t: string) => { copied.push(t); return Promise.resolve() } } })
    Object.defineProperty(navigator, 'share', { value: ({ url }: { url: string }) => { copied.push(url); return Promise.resolve() } })
  })
  const db = await fake(page)
  await page.goto(`trip/${TRIP}`)
  await page.getByRole('button', { name: /^People/ }).click()
  await btn(page, 'Invite someone').click()
  await page.getByLabel('They can').selectOption('Only look')
  const send = btn(page, isMobile ? 'Share invite link' : 'Copy invite link')
  await send.click()
  const copied = () => page.evaluate(() => (window as unknown as { copied: string[] }).copied)
  await expect.poll(copied).toEqual([expect.stringMatching(/\/join#f{64}$/)])
  await send.click()
  await expect.poll(async () => (await copied()).length).toBe(2)
  expect(db.writes).toEqual([{ method: 'POST', table: 'create_invite', body: { p_trip: TRIP, p_role: 'viewer' } }])
})

test('only the owner can invite or delete the trip', async ({ page }) => {
  await fake(page, {}, { role: 'editor' })
  await page.goto(`trip/${TRIP}`)
  await btn(page, 'Edit trip').click()
  await expect(btn(page, 'Delete trip')).toHaveCount(0)
  await sheet(page).getByRole('button', { name: /^People/ }).click()
  await expect(sheet(page).getByText('Sam Sample')).toBeVisible()
  await expect(btn(page, 'Invite someone')).toHaveCount(0)
})

test('popups fit in three quarters of a phone without scrolling', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Phone sizes only')
  await page.setViewportSize({ width: 393, height: 760 }) // a regular iPhone inside Safari
  await fake(page, { trip_cities: [{ id: 'c', trip_id: TRIP, name: 'Rome', position: 0, time_zone: null, arrive_on: null, leave_on: null }],
    documents: [{ id: 'd', trip_id: TRIP, item_id: null, kind: 'note', title: 'Wifi', visibility: 'shared', body: 'x', created_by: ME, created_at: '2030-01-01T00:00:00Z' }] })
  const fits = async (name: string, stay = false) => {
    await expect(sheet(page).getByRole('heading', { name, exact: true })).toBeVisible()
    const box = await sheet(page).evaluate((e) => ({ tall: e.getBoundingClientRect().height / window.innerHeight, hidden: e.scrollHeight - e.clientHeight }))
    expect(box.tall, name).toBeLessThanOrEqual(.75)
    expect(box.hidden, name).toBeLessThanOrEqual(1)
    if (stay) return
    await btn(page, 'Close').click()
    await expect(sheet(page)).toHaveCount(0)
    await page.waitForFunction(() => !(history.state as { sheet?: boolean } | null)?.sheet)
  }
  await page.goto('')
  await btn(page, 'New trip').click()
  await fits('New trip')
  await page.goto(`trip/${TRIP}`)
  for (const row of ['Cover photo', 'Name', 'Dates', 'Delete trip']) {
    await btn(page, 'Edit trip').click()
    await fits('Trip settings', true)
    await sheet(page).getByRole('button', { name: new RegExp(`^${row}`) }).click()
    await fits(row)
  }
  await btn(page, 'Edit trip').click()
  await sheet(page).getByRole('button', { name: /^Places/ }).click()
  await fits('Places', true)
  await sheet(page).getByRole('button', { name: /^Rome/ }).click()
  await fits('Rome')
  await page.getByRole('button', { name: /^People/ }).click()
  await fits("Who's going", true)
  await btn(page, 'Invite someone').click()
  await fits('Invite someone')
  await page.goto(`trip/${TRIP}?tab=documents`)
  await btn(page, 'Add document').click()
  await fits('Add document', true)
  await pick(page, 'Photo or PDF', pdf)
  await fits('Add file')
  for (const kind of ['Link', 'Note']) {
    await btn(page, 'Add document').click()
    await btn(page, kind).click()
    await fits(`Add ${kind.toLowerCase()}`)
  }
  await page.getByRole('button', { name: /^Wifi/ }).click()
  await fits('Wifi')
  await btn(page, 'New list').click()
  await fits('New list')
  await page.getByRole('button', { name: /^Offline/ }).click()
  await fits('Take it with you')
})
