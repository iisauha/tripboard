import { expect, test, type Locator, type Page } from '@playwright/test'
import { cost, fake, flight, FRIEND, item, ME, share, trip, TRIP } from './fake.ts'

const LONG = `${'Verylongname'.repeat(8)} and then more ordinary words to wrap around`
const open = (page: Page, tab = 'plan') => page.goto(`trip/${TRIP}?tab=${tab}`)
const sheet = (page: Page) => page.getByRole('dialog')
const save = (page: Page) => sheet(page).getByRole('button', { name: 'Save', exact: true })

// On a phone, anything too wide makes the whole page zoom out and cuts off the sheets.
async function fits(page: Page) {
  const width = page.viewportSize()!.width
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
}

test.beforeEach(({ page }) => {
  page.on('pageerror', (e) => { throw e })
})

// The first step of adding something: a name, without choosing a place for it.
async function named(page: Page, name: string) {
  await page.getByLabel('Name', { exact: true }).fill(name)
  await sheet(page).getByRole('button', { name: `Just use “${name}”` }).click()
}

test('very long text never makes a screen too wide, or covers its buttons', async ({ page }) => {
  const f = item({ kind: 'flight', title: LONG, day: '2030-06-02' })
  await fake(page, {
    trips: [trip({ title: LONG, countries: ['ES', 'PT', 'FR', 'IT', 'DE', 'NL', 'BE', 'CH', 'AT', 'GB', 'IE', 'GR'] })],
    items: [f, item({ title: LONG, address: LONG, notes: `${LONG}\n${LONG}`, url: `https://example.com/${'x'.repeat(300)}`, start_time: '09:00:00', status: 'to_book',
      travel_mode: 'walk', travel_minutes: 95, travel_note: LONG, cost_per_person: 99999999, currency: 'JPY' }), item({ title: LONG, day: null })],
    flights: [flight(f.id)],
    trip_cities: [{ id: 'c', trip_id: TRIP, name: LONG, time_zone: 'Europe/Lisbon', arrive_on: null, leave_on: null }],
    trip_lists: [{ id: 'l', trip_id: TRIP, title: LONG, visibility: 'shared' }],
    list_items: [{ id: 'e', trip_id: TRIP, list_id: 'l', label: LONG, done: false }],
    documents: [{ id: 'd', trip_id: TRIP, kind: 'note', title: LONG, visibility: 'shared', body: LONG, created_at: '2030-01-01T00:00:00Z' }],
    journal_entries: [{ id: 'j', trip_id: TRIP, day: '2030-06-03', body: LONG, visibility: 'shared' }],
    expenses: [cost(LONG, 99999999, [share(FRIEND, 99999999), share(ME, 0, 99999999)])],
    option_groups: [{ id: 'g', trip_id: TRIP, title: LONG, day: '2030-06-03', start_time: '19:00:00', chosen_item_id: null }],
  })
  await page.goto('')
  await expect(page.getByRole('heading', { name: 'Your trips' })).toBeVisible()
  await fits(page)
  for (const tab of ['plan', 'costs', 'documents']) {
    await open(page, tab)
    await expect(page.locator('.tabpanel:not([hidden]) .card').first()).toBeVisible()
    await page.waitForLoadState('networkidle')
    await fits(page)
  }
  // On a phone the photo and its buttons are on the first tab only.
  await open(page)
  await page.getByRole('button', { name: 'Edit trip' }).click()
  await expect(sheet(page)).toBeVisible()
  await fits(page)
  await sheet(page).getByRole('button', { name: 'Close' }).click()
  await page.locator('.hero').getByRole('link', { name: 'Back to your trips' }).click()
  await expect(page.getByRole('heading', { name: 'Your trips' })).toBeVisible()
})

test('tapping Save twice adds one plan', async ({ page }) => {
  const db = await fake(page)
  db.delay = 150
  await open(page)
  await page.getByRole('button', { name: 'Add activity' }).click()
  await named(page, 'Castle')
  await sheet(page).getByRole('button', { name: 'Add activity' }).dblclick()
  await expect(sheet(page)).toBeHidden()
  await expect(page.getByRole('button', { name: /Castle/ })).toBeVisible()
  expect(db.tables.items).toHaveLength(1)
})

test('an empty trip shows every tab without problems', async ({ page }) => {
  const problems: string[] = []
  page.on('pageerror', (e) => problems.push(e.message))
  await fake(page)
  await open(page)
  for (const tab of ['Costs', 'Documents', 'Itinerary']) {
    await page.getByRole('navigation').getByText(tab, { exact: true }).click()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await fits(page)
  }
  expect(problems).toEqual([])
})

test('a very full trip opens and every day can be reached', async ({ page }) => {
  await fake(page, {
    trips: [trip({ end_date: '2030-08-31' })],
    items: Array.from({ length: 450 }, (_, n) => item({ title: `Stop ${n}`, day: new Date(Date.UTC(2030, 5, 3 + (n % 90))).toISOString().slice(0, 10), start_time: '09:00:00' })),
  })
  await open(page)
  await expect(page.locator('.page:not([inert])').getByRole('button', { name: /^Stop / })).toHaveCount(5)
  await page.getByRole('button', { name: 'Saturday, Aug 31', exact: true }).click()
  await expect(page.getByRole('button', { name: /Stop 89/ })).toBeInViewport()
  await fits(page)
})

test('tapping Create trip twice makes one trip', async ({ page }) => {
  const db = await fake(page)
  db.delay = 150
  await page.goto('')
  await page.getByRole('button', { name: 'New trip' }).click()
  await page.getByLabel('Where to').fill('Oslo, Bergen')
  await page.getByLabel('First day').fill('2030-07-01')
  await page.getByLabel('Last day').fill('2030-07-02')
  await page.getByRole('button', { name: 'Create trip' }).dblclick()
  await expect(page.getByRole('heading', { name: 'Oslo and Bergen' })).toBeVisible()
  expect(db.writes.filter((w) => w.table === 'create_trip')).toHaveLength(1)
})

test('a lost connection keeps what was typed, and saving works afterwards', async ({ page }) => {
  const db = await fake(page)
  await open(page)
  await page.getByRole('button', { name: 'Add activity' }).click()
  await named(page, 'Castle')
  await page.getByLabel('Time').fill('10:00')
  db.broken = true
  await sheet(page).getByRole('button', { name: 'Add activity' }).click()
  await expect(sheet(page).getByRole('alert')).toContainText("Couldn't save")
  await expect(sheet(page).getByText('Castle')).toBeVisible()
  await expect(page.getByLabel('Time')).toHaveValue('10:00')
  db.broken = false
  await sheet(page).getByRole('button', { name: 'Add activity' }).click()
  await expect(sheet(page)).toBeHidden()
  expect(db.tables.items).toHaveLength(1)
})

test('a plan can run past midnight', async ({ page }) => {
  const db = await fake(page, { items: [item({ title: 'Late show', day: '2030-06-03', start_time: '22:00:00' })] })
  await open(page)
  await page.getByRole('button', { name: /Late show/ }).first().click()
  await sheet(page).getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Ends').fill('01:00')
  await expect(sheet(page).getByText('Ends the next day')).toBeVisible()
  await save(page).click()
  await expect(page.getByRole('dialog', { name: 'Edit activity' })).toHaveCount(0)
  expect(db.tables.items![0]).toMatchObject({ start_time: '22:00', end_time: '01:00' })
})

test('a flight before the first day can be opened, and does not block editing the trip', async ({ page }) => {
  const f = item({ kind: 'flight', title: 'JFK to LIS', day: '2030-06-02', start_time: '22:00:00' })
  const db = await fake(page, { items: [f], flights: [flight(f.id)] })
  await open(page)
  await page.getByRole('button', { name: /Fly to Lisbon/ }).click()
  await sheet(page).getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(sheet(page).getByRole('button', { name: 'Delete' })).toBeVisible()
  await page.goBack()
  await expect(sheet(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Edit trip' }).click()
  await sheet(page).getByRole('button', { name: /^Dates/ }).click()
  await page.getByLabel('Last day').fill('2030-06-08')
  await save(page).click()
  await expect(sheet(page).getByRole('button', { name: 'Dates Jun 3 to Jun 8' })).toBeVisible()
  expect(db.tables.trips![0]!.end_date).toBe('2030-06-08')
})

test('going back the moment one sheet replaces another still closes it', async ({ page }) => {
  await fake(page, { items: [item({ title: 'Museum' })] })
  await open(page)
  // A slow phone: whatever the page puts off for a moment takes a while.
  await page.evaluate(() => {
    const own = window.setTimeout
    window.setTimeout = ((run: () => void, ms?: number, ...rest: unknown[]) => own(run, ms || 300, ...rest)) as typeof window.setTimeout
  })
  await page.getByRole('button', { name: /Museum/ }).first().click()
  await sheet(page).getByRole('button', { name: 'Edit', exact: true }).click()
  await expect(sheet(page).getByRole('heading', { name: 'Edit activity' })).toBeVisible()
  await page.goBack()
  await expect(sheet(page)).toHaveCount(0)
  await expect(page).toHaveURL(/trip/)
})

test('changing the day a flight leaves moves its times too', async ({ page }) => {
  const f = item({ kind: 'flight', title: 'JFK to LIS', day: '2030-06-02', start_time: '22:00:00' })
  const db = await fake(page, { items: [f], flights: [{ ...flight(f.id), live_status: 'Delayed' }] })
  await open(page)
  await page.getByRole('button', { name: /Fly to Lisbon/ }).click()
  await sheet(page).getByRole('button', { name: 'Edit', exact: true }).click()
  const before = { ...db.tables.flights![0]! } as Record<string, string>
  const [left, landed] = [await page.getByLabel('Leaves', { exact: true }).inputValue(), await page.getByLabel('Lands', { exact: true }).inputValue()]
  const next = (d: string) => new Date(Date.parse(d) + 86_400_000).toISOString().slice(0, 10)
  await page.getByLabel('Leaves', { exact: true }).fill(next(left))
  await expect(page.getByLabel('Lands', { exact: true })).toHaveValue(next(landed))
  await save(page).click()
  await expect(page.getByRole('dialog', { name: 'Edit flight' })).toHaveCount(0)
  const now = db.tables.flights![0]! as Record<string, string>
  for (const key of ['departs_at', 'arrives_at']) expect(Date.parse(now[key]!) - Date.parse(before[key]!), key).toBe(86_400_000)
  expect(now.live_status).toBeNull()
  expect(db.tables.items![0]).toMatchObject({ day: next(left), title: 'JFK to LIS' })
})

test('the phone back button closes an open sheet and stays on the trip', async ({ page }) => {
  await fake(page)
  await page.goto('')
  await page.getByRole('link', { name: /Sample trip/ }).click()
  await page.getByRole('button', { name: 'Add activity' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Castle')
  await page.goBack()
  await expect(sheet(page)).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Sample trip' })).toBeVisible()
})

test('adding a note to a plan shows it there, and back closes one form at a time', async ({ page }) => {
  const state = await fake(page, { items: [item({ title: 'Museum' })] })
  await open(page)
  await page.getByRole('button', { name: /Museum/ }).first().click()
  const plan = page.getByRole('dialog', { name: 'Museum', exact: true })
  const add = page.getByRole('dialog', { name: 'Notes', exact: true })
  await plan.getByRole('button', { name: 'Notes Add' }).click()
  await expect(add).toBeVisible()
  await page.goBack()
  await expect(add).toBeHidden()
  await expect(plan).toBeVisible()

  await plan.getByRole('button', { name: 'Notes Add' }).click()
  await add.getByRole('textbox', { name: 'Notes' }).fill('Use the side entrance')
  await add.getByRole('button', { name: 'Save' }).click()
  await expect(add).toBeHidden()
  await plan.getByRole('button', { name: 'Notes', exact: true }).click()
  await expect(add.getByRole('textbox', { name: 'Notes' })).toHaveValue('Use the side entrance')
  await page.goBack()
  await expect(add).toBeHidden()
  expect(state.writes.filter((w) => w.table === 'items')).toHaveLength(0)

  await page.goBack()
  await expect(plan).toBeHidden()
  await expect(sheet(page)).toHaveCount(0)
  await expect(page).toHaveURL(/\/trip\//)
})

test('going back quickly through stacked forms closes them and stays in the app', async ({ page }) => {
  await fake(page, { items: [item({ title: 'Museum' })] })
  await open(page)
  await page.getByRole('button', { name: /Museum/ }).first().click()
  await sheet(page).getByRole('button', { name: 'Notes Add' }).click()
  await expect(sheet(page)).toHaveCount(2)
  await page.evaluate(() => { history.back(); history.back() })
  await expect(sheet(page)).toHaveCount(0)
  // Closing with the button leaves no step behind, so the next back leaves the trip.
  await page.getByRole('button', { name: /Museum/ }).first().click()
  await sheet(page).getByRole('button', { name: 'Close', exact: true }).click()
  await expect(sheet(page)).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => (history.state as { sheet?: number } | null)?.sheet)).toBeFalsy()
  await expect(page).toHaveURL(/\/trip\//)
})

test('a viewer sees the trip and no way to change it', async ({ page }) => {
  await fake(page, { items: [item({ title: 'Castle', start_time: '09:00:00' })] }, { role: 'viewer' })
  await open(page)
  await expect(page.getByRole('button', { name: /Castle/ })).toBeVisible()
  for (const name of ['Add activity', 'Add food', 'Add travel', 'Add stay', 'Add flight', 'Edit trip', 'Add to Monday, Jun 3']) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: /Castle/ }).click()
  await expect(sheet(page).getByText('9:00 AM')).toBeVisible()
  for (const name of ['Edit', 'Save']) await expect(sheet(page).getByRole('button', { name, exact: true })).toHaveCount(0)
})

test('only the owner can delete a trip, after typing its name', async ({ page }) => {
  const db = await fake(page)
  await open(page)
  await page.getByRole('button', { name: 'Edit trip' }).click()
  await sheet(page).getByRole('button', { name: 'Delete trip' }).click()
  const last = sheet(page).getByRole('button', { name: 'Delete for everyone' })
  await expect(last).toBeDisabled()
  // The warning must be on screen, not below the edge or under the buttons.
  await expect(sheet(page).getByText(/It can't be undone/)).toBeInViewport({ ratio: 1 })
  await sheet(page).getByLabel(/to confirm/).fill('Sample')
  await expect(last).toBeDisabled()
  await sheet(page).getByLabel(/to confirm/).fill('sample trip')
  await last.click()
  await expect(page.getByRole('heading', { name: 'Your trips' })).toBeVisible()
  expect(db.writes).toEqual([{ method: 'POST', table: 'delete-trip', body: { trip: TRIP } }])
})

test('a cost takes an amount and an event, and splits to the cent', async ({ page }) => {
  const dinner = item({ kind: 'food', title: 'Harbor dinner' })
  const db = await fake(page, { items: [dinner] })
  await open(page, 'costs')
  await page.getByRole('button', { name: 'Add cost' }).click()
  await expect(page.getByLabel('Amount', { exact: true })).toBeFocused()
  await page.keyboard.type('10.01')
  await sheet(page).getByRole('button', { name: 'Add cost' }).click()
  await expect(sheet(page).getByRole('alert')).toContainText('Choose what this is for')
  await page.getByLabel('For', { exact: true }).selectOption(String(dinner.id))
  await sheet(page).getByRole('button', { name: 'Add cost' }).click()
  await expect(sheet(page)).toBeHidden()
  const body = db.writes[0]!.body as { p_shares: Record<string, number> }
  expect(body).toMatchObject({ p_title: 'Harbor dinner', p_category: 'food', p_item: dinner.id, p_charged: true, p_split_by: 'equal' })
  expect(Object.values(body.p_shares).sort()).toEqual([5, 5.01])
  await expect(page.getByRole('button', { name: /^Harbor dinner/ })).toContainText('$10.01')
})

test('two people pay, the split is 70 to 30, and one payment settles it', async ({ page }) => {
  const db = await fake(page, { expenses: [cost('Rail pass', 40, [share(ME, 20), share(FRIEND, 20)], { charged: false })] })
  await open(page, 'costs')
  await page.getByRole('button', { name: 'Add cost' }).click()
  const add = sheet(page).getByRole('button', { name: 'Add cost' })
  await page.getByLabel('Name', { exact: true }).fill('Hotel')
  await page.getByLabel('Amount', { exact: true }).fill('200')
  await page.getByLabel('Paid by').selectOption('Several people')
  await page.getByLabel('You, paid').fill('150')
  await add.click()
  await expect(sheet(page).getByRole('alert')).toContainText('$250.00, not $200.00')
  await page.getByLabel('Sam Sample, paid').fill('50')
  await sheet(page).getByRole('button', { name: 'More' }).click()
  await page.getByLabel('Split', { exact: true }).selectOption('By percent')
  await page.getByLabel('You, percent').fill('30')
  await add.click()
  await expect(sheet(page).getByRole('alert')).toContainText('80, not 100')
  await page.getByLabel('Sam Sample, percent').fill('70')
  await page.getByLabel('Note').fill('Two nights')
  await add.click()
  await expect(sheet(page)).toBeHidden()
  expect(db.writes.at(-1)!.body).toMatchObject({ p_shares: { [ME]: 60, [FRIEND]: 140 }, p_paid: { [ME]: 150, [FRIEND]: 50 }, p_split_by: 'percent', p_note: 'Two nights' })

  // A cost not paid yet is in the total, but nobody owes for it.
  await expect(page.getByRole('button', { name: /^Total/ })).toContainText('$240.00')
  await expect(page.getByRole('button', { name: /^Rail pass/ })).toContainText('Not paid yet')
  await expect(page.getByRole('button', { name: /^Hotel/ })).toContainText('Sam owes you $90')
  await page.getByRole('button', { name: /^Hotel/ }).click()
  await expect(sheet(page)).toContainText('Two nights')
  await expect(sheet(page)).toContainText('Owes you $90.00')
  await sheet(page).getByRole('button', { name: 'Edit' }).click()
  await expect(page.getByLabel('Sam Sample, percent')).toHaveValue('70')
  await expect(page.getByLabel('Note')).toHaveValue('Two nights')
  await sheet(page).getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: /^Sam owes you/ }).click()
  await sheet(page).getByRole('button', { name: 'Mark as paid back' }).click()
  await expect(page.getByRole('button', { name: /^Sam owes you/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Hotel/ })).toContainText('Settled')
  expect(db.writes.at(-1)!.body).toMatchObject({ p_from: FRIEND, p_to: ME, p_amount: 90, p_close: true })
})

test('a planned cost is paid in one tap, then settled, then opened again', async ({ page }) => {
  const db = await fake(page, { expenses: [cost('Rail pass', 40, [share(ME, 10, 0, 1), share(FRIEND, 30, 40, 3)], { charged: false, split_by: 'shares' })] })
  await open(page, 'costs')
  await page.getByRole('button', { name: /^Rail pass/ }).click()
  await sheet(page).getByRole('button', { name: 'I paid' }).click()
  await expect(sheet(page)).toContainText('Owes you $30.00')
  expect(db.writes.at(-1)!.body).toMatchObject({ p_charged: true, p_split_by: 'shares', p_paid: { [ME]: 40 }, p_shares: { [ME]: 10, [FRIEND]: 30 }, p_weights: { [ME]: 1, [FRIEND]: 3 } })
  await sheet(page).getByRole('button', { name: 'Mark settled' }).click()
  await expect(sheet(page)).toContainText('Settled.')
  await sheet(page).getByRole('button', { name: 'Not settled' }).click()
  await expect(sheet(page).getByRole('button', { name: 'Mark settled' })).toBeVisible()
})

test('every costs popup fits in three quarters of the screen', async ({ page }) => {
  await fake(page, { trip_budgets: [{ trip_id: TRIP, amount: 2000 }], expenses: [cost('Hotel', 100, [share(ME, 40, 100, 40), share(FRIEND, 60, 0, 60)], { split_by: 'percent' })] })
  await open(page, 'costs')
  for (const name of [/^Add cost/, /^Hotel/, /^Total/, /^Sam owes you/]) {
    await page.getByRole('button', { name }).click()
    await expect(sheet(page)).toBeVisible()
    // Adding a cost opens the keypad, which has its own room. This looks at the sheet without it.
    await page.evaluate(() => (document.activeElement as HTMLElement).blur())
    await expect(page.locator('[data-typing]')).toHaveCount(0)
    const { tall, hidden } = await sheet(page).evaluate((e) => ({ tall: e.getBoundingClientRect().height / innerHeight, hidden: e.scrollHeight - e.clientHeight }))
    expect(tall, String(name)).toBeLessThanOrEqual(0.75)
    expect(hidden, String(name)).toBeLessThanOrEqual(1)
    await sheet(page).getByRole('button', { name: 'Close' }).click()
    await expect(sheet(page)).toHaveCount(0)
  }
})

test('a viewer can look at a cost but not change it', async ({ page }) => {
  await fake(page, { expenses: [cost('Hotel', 100, [share(ME, 50), share(FRIEND, 50, 100)])] }, { role: 'viewer' })
  await open(page, 'costs')
  await expect(page.getByRole('button', { name: 'Add cost' })).toHaveCount(0)
  await page.getByRole('button', { name: /^Hotel/ }).click()
  await expect(sheet(page)).toContainText('You owe Sam $50.00')
  await expect(sheet(page).getByRole('button')).toHaveCount(1)
})

test('a file that is not really a PDF is refused', async ({ page }) => {
  const db = await fake(page)
  await open(page, 'documents')
  await page.getByRole('button', { name: 'Add document' }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Photo or PDF' }).click()
  await (await chooser).setFiles({ name: 'ticket.pdf', mimeType: 'application/pdf', buffer: Buffer.from('<html>') })
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('ticket')
  await page.getByRole('button', { name: 'Save file' }).click()
  await expect(sheet(page).getByRole('alert')).toContainText('Use a PDF or a photo')
  expect(db.writes).toHaveLength(0)
})

// A finger on the day card, moved in small steps and lifted. `rest` holds it still first.
const drag = (page: Page, { x, y = 0, ms = 150, rest = 0 }: { x: number; y?: number; ms?: number; rest?: number }) =>
  page.locator('.page:not([inert])').evaluate(async (el, d) => {
    const send = (type: string, k: number) => {
      const touch = new Touch({ identifier: 1, target: el, clientX: 200 + d.x * k, clientY: 400 + d.y * k })
      el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [touch], changedTouches: [touch] }))
    }
    const wait = (time: number) => new Promise((done) => setTimeout(done, time))
    send('touchstart', 0)
    for (let i = 1; i <= 10; i++) { await wait(d.ms / 10); send('touchmove', i / 10) }
    if (d.rest) await wait(d.rest)
    send('touchend', 1)
  }, { x, y, ms, rest })

const shownDay = (page: Page) => page.locator('.page:not([inert])')
// Where a day really sits, not just which one is marked.
const inPlace = (page: Page, day: string) => expect.poll(() => page.evaluate((d) => {
  const [box, el] = [document.querySelector('.pages')!, document.querySelector(`[data-day="${d}"]`)!].map((e) => e.getBoundingClientRect())
  return Math.abs(box!.left - el!.left)
}, day)).toBeLessThan(2)

test('each day is a page: jump, turn, and the screen stays where it is', async ({ page, isMobile }) => {
  const stops = ['2030-06-03', '2030-06-04', '2030-06-05'].flatMap((day) => Array.from({ length: 16 }, (_, n) =>
    item({ title: `Stop ${n + 1}`, day, start_time: `${String(6 + n).padStart(2, '0')}:00:00`, address: `Street ${n}` })))
  await fake(page, { items: stops })
  await open(page)
  const chosen = page.locator('.days [aria-pressed=true]')
  await expect(chosen).toHaveAccessibleName('Monday, Jun 3') // the first day, outside the trip's dates
  await page.getByRole('button', { name: 'Wednesday, Jun 5', exact: true }).click()
  await inPlace(page, '2030-06-05')
  await page.keyboard.press('ArrowLeft')
  await inPlace(page, '2030-06-04')
  await expect(chosen).toHaveAccessibleName('Tuesday, Jun 4')

  // Deep into Tuesday, no way of changing days moves the screen up or down.
  const stop = (n: number) => shownDay(page).getByRole('button', { name: `Stop ${n} `, exact: false })
  await stop(9).evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const height = () => shownDay(page).evaluate((el) => Math.round(el.getBoundingClientRect().top))
  const before = await height()
  await drag(page, { x: 200 })
  await inPlace(page, '2030-06-03')
  expect(await height()).toBe(before)
  await page.getByRole('button', { name: 'Wednesday, Jun 5', exact: true }).click()
  await inPlace(page, '2030-06-05')
  expect(await height()).toBe(before)
  await stop(9).click()
  await sheet(page).getByRole('button', { name: 'Close', exact: true }).click()
  await expect(sheet(page)).toHaveCount(0)
  expect(await height()).toBe(before)
  await page.getByRole('button', { name: 'Tuesday, Jun 4', exact: true }).click()
  await inPlace(page, '2030-06-04')
  await fits(page)

  await page.getByRole('button', { name: 'Wednesday, Jun 5', exact: true }).click()
  await inPlace(page, '2030-06-05')
  await expect(page.getByRole('button', { name: 'Next day', exact: true })).toHaveCount(isMobile ? 0 : 1)
  await shownDay(page).getByRole('button', { name: 'Map of Wednesday, Jun 5' }).click()
  await expect(page.locator('.daymapbox')).toHaveCount(1)
  await expect(shownDay(page).locator('h3')).toBeInViewport({ ratio: .99 })

  // Other tabs don't lose the page.
  await page.getByRole('navigation').getByText('Costs', { exact: true }).click()
  await page.getByRole('navigation').getByText('Itinerary', { exact: true }).click()
  await inPlace(page, '2030-06-05')
})

test('one swipe turns one day and always ends on a whole day', async ({ page }) => {
  await fake(page, { items: ['2030-06-03', '2030-06-04', '2030-06-05', '2030-06-06'].map((day) => item({ title: 'Walk', day, start_time: '10:00:00' })) })
  await open(page)
  const ends = async (day: string) => {
    await inPlace(page, day)
    await expect(shownDay(page)).toHaveAttribute('data-day', day)
  }
  await expect(shownDay(page)).toBeVisible()
  await ends('2030-06-03')
  await drag(page, { x: 150 }) // nothing before the first day
  await ends('2030-06-03')
  await drag(page, { x: -25, ms: 40 }) // too short
  await ends('2030-06-03')
  await drag(page, { x: -80, y: 90 }) // a crooked scroll
  await ends('2030-06-03')
  await drag(page, { x: -90, ms: 500, rest: 200 }) // slow, stopped, let go early
  await ends('2030-06-03')
  await drag(page, { x: -60, ms: 60 }) // a flick
  await ends('2030-06-04')
  await drag(page, { x: -900, ms: 60 }) // a huge one still turns one page
  await ends('2030-06-05')
  await drag(page, { x: 200, ms: 60 }) // two in a row, the second before the first has landed
  await drag(page, { x: 200, ms: 60 })
  await ends('2030-06-03')
})

test('tapping dates never moves the screen, and the strip slides without a number blinking', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const days = Array.from({ length: 20 }, (_, n) => `2030-06-${String(n + 1).padStart(2, '0')}`)
  await fake(page, {
    trips: [trip({ start_date: '2030-06-01', end_date: '2030-06-20' })],
    items: days.flatMap((day, n) => Array.from({ length: n % 3 ? 2 : 14 }, (_, i) => item({ title: `Stop ${i + 1}`, day, start_time: `${String(6 + i).padStart(2, '0')}:00:00` }))),
  })
  await open(page)
  await expect(shownDay(page)).toHaveAttribute('data-day', '2030-06-01')
  // Every frame while the days turn: where the strip is, and how its numbers look.
  const turn = (to: number[]) => page.evaluate(async (to) => {
    const strip = document.querySelector<HTMLElement>('.days')!
    const dates = [...strip.querySelectorAll('button')]
    const looks = new Set<string>()
    const [slid, tops]: number[][] = [[], []]
    for (const n of to) {
      dates[n - 1]!.click()
      for (const t = performance.now(); performance.now() - t < 450;) {
        await new Promise(requestAnimationFrame)
        slid.push(strip.scrollLeft)
        tops.push(Math.round(strip.getBoundingClientRect().top))
        looks.add(dates.map((e) => `${e.textContent} ${e.offsetLeft} ${getComputedStyle(e.querySelector('b')!).color}`).join())
      }
    }
    return { looks: looks.size, places: new Set(slid.map(Math.round)).size, tops: Math.max(...tops) - Math.min(...tops) }
  }, to)
  for (const scroll of [0, 300, 900]) {
    await page.evaluate((y) => window.scrollTo(0, y), scroll)
    const seen = await turn([10, 11, 12, 2, 19, 10])
    expect(seen.looks, `${scroll}`).toBe(1)
    expect(seen.tops, `${scroll}`).toBeLessThanOrEqual(1)
    expect(seen.places, 'it slides, not jumps').toBeGreaterThan(20)
  }
})

test('a missing or closed trip explains itself', async ({ page }) => {
  await fake(page, { trips: [] })
  await open(page)
  await expect(page.getByRole('heading', { name: "This trip isn't open to you" })).toBeVisible()
  await page.getByRole('link', { name: 'See your trips' }).click()
  await expect(page.getByText('Where to first?')).toBeVisible()
})

test.describe('far from the trip', () => {
  test.use({ timezoneId: 'Pacific/Kiritimati' })
  test('days and flight times stay those of the place', async ({ page }) => {
    const f = item({ kind: 'flight', title: 'JFK to LIS', day: '2030-06-02', start_time: '22:00:00' })
    await fake(page, { items: [f, item({ title: 'Castle', start_time: '09:00:00' })], flights: [flight(f.id)] })
    await open(page)
    await expect(page.locator('.days button').first()).toHaveAccessibleName('Sunday, Jun 2') // the flight leaves the evening before
    await expect(page.getByRole('button', { name: /Fly to Lisbon/ })).toContainText('10:00 PM')
    await expect(page.getByRole('button', { name: /Castle/ })).toContainText('9:00 AM')
    await page.getByRole('button', { name: /Fly to Lisbon/ }).click()
    await expect(page.locator('.flightcard')).toContainText('10:00 PM')
    await expect(page.locator('.flightcard')).toContainText('Sunday, Jun 2')
  })
})

test('a ride from the airport asks a few things, and Google Maps gets the real place', async ({ page }) => {
  const f = item({ kind: 'flight', title: 'JFK to LIS', day: '2030-06-02', start_time: '22:00:00' })
  const stay = item({ kind: 'lodging', title: 'Sample flat', day: '2030-06-03', end_day: '2030-06-06', start_time: '15:00:00' })
  const other = item({ kind: 'lodging', title: 'Other flat', day: '2030-06-06', address: 'Rua 9', lat: 38.7, lng: -9.1 })
  const db = await fake(page, { items: [f, stay, other], flights: [flight(f.id)], option_groups: [] })
  await open(page)
  await page.locator('.days').getByRole('button', { name: 'Monday, Jun 3', exact: true }).click()
  const day = shownDay(page)
  await day.getByRole('button', { name: /Getting from LIS/ }).click()
  const [how, to] = ['How', 'Where to'].map((name) => sheet(page).getByRole('combobox', { name, exact: true })) as [Locator, Locator]
  await expect(how.locator('option:checked')).toHaveText('Taxi/Uber')
  await expect(sheet(page).getByRole('combobox')).toHaveCount(4)
  // The stay has no address yet, so nothing vague goes to Google.
  await sheet(page).getByRole('button', { name: 'Add Taxi/Uber' }).click()
  await expect(sheet(page).getByRole('heading', { name: 'Taxi/Uber to Sample flat' })).toBeVisible()
  await expect(sheet(page).getByRole('link', { name: /Google Maps/ })).toHaveCount(0)
  await expect(sheet(page).getByRole('button', { name: 'Add address to Sample flat' })).toBeVisible()

  // On a slow connection a second choice waits for the first, instead of adding things twice.
  await page.route(/option_groups/, async (route) => { await new Promise((done) => setTimeout(done, 300)); await route.fallback() })
  await to.selectOption('Other flat')
  await how.selectOption('transit')
  const link = sheet(page).getByRole('link', { name: 'Route', exact: true })
  await expect(link).toHaveAttribute('href', /origin=LIS\+airport&destination=38.7%2C-9.1&travelmode=transit/)
  // The length starts as a guess from the distance, and moves the arrival.
  const time = sheet(page).getByRole('combobox', { name: 'Est. travel time' })
  await expect(time.locator('option:checked')).toHaveText(/min$/)
  await time.selectOption('45 min')
  await expect(sheet(page)).toContainText('You get there around 11:45 AM')
  // So does leaving the airport sooner.
  const leave = sheet(page).getByRole('combobox', { name: 'Leave airport' })
  await expect(leave.locator('option:checked')).toHaveText('11:00 AM, 1 h after landing')
  await leave.selectOption('10:30 AM, 30 min after landing')
  await expect(sheet(page)).toContainText('You get there around 11:15 AM')
  await sheet(page).getByRole('button', { name: 'Close', exact: true }).click()
  await expect(day.getByRole('button', { name: /Transit to Other flat/ })).toContainText('(approx 45 min)')
  await expect(day.getByRole('button', { name: /Getting from LIS/ })).toHaveCount(0)
  // The taxi is kept for whoever goes back to it.
  expect(db.tables.items!.filter((i) => i.option_group_id)).toHaveLength(2)
  expect(db.tables.items!.find((i) => i.travel_mode === 'transit')).toMatchObject({ travel_minutes: 45 })

  await day.getByRole('button', { name: /Transit to/ }).click()
  await sheet(page).getByRole('button', { name: 'Delete' }).click()
  await sheet(page).getByRole('button', { name: 'Really delete?' }).click()
  await expect(sheet(page)).toHaveCount(0)
  await expect(day.getByRole('button', { name: /Getting from LIS/ })).toBeVisible()
})

test('when to be at the airport can be changed, and decides when to leave', async ({ page }) => {
  const f = item({ kind: 'flight', title: 'JFK to LIS', day: '2030-06-02', start_time: '22:00:00' })
  const home = item({ kind: 'lodging', title: 'Sample flat', day: '2030-06-01', end_day: '2030-06-02', address: 'Street 1', lat: 40.7, lng: -73.9 })
  await fake(page, { items: [f, home], flights: [flight(f.id)], option_groups: [] })
  await open(page)
  await page.locator('.days').getByRole('button', { name: 'Sunday, Jun 2', exact: true }).click()
  await shownDay(page).getByRole('button', { name: /Getting to JFK/ }).click()
  await sheet(page).getByRole('combobox', { name: 'Est. travel time' }).selectOption('30 min')
  await expect(sheet(page)).toContainText('Leave by 6:30 PM')
  await sheet(page).getByRole('combobox', { name: 'Be at airport' }).selectOption('8:00 PM, 2 h before the flight')
  await expect(sheet(page)).toContainText('Leave by 7:30 PM')
  await sheet(page).getByRole('button', { name: 'Add Taxi/Uber' }).click()
  await expect(sheet(page).getByRole('heading', { name: 'Taxi/Uber to JFK' })).toBeVisible()
  await sheet(page).getByRole('button', { name: 'Close', exact: true }).click()
  await expect(shownDay(page).getByRole('button', { name: /Taxi\/Uber to JFK/ })).toContainText('(approx 30 min)')
})

test('the way to an event is a line under the one before, and minutes from another way are dropped', async ({ page }) => {
  const museum = item({ title: 'Museum', start_time: '10:00:00', travel_mode: 'walk', travel_minutes: 20, lat: 38.7, lng: -9.1 })
  const db = await fake(page, { items: [item({ title: 'Breakfast', start_time: '09:00:00', lat: 38.71, lng: -9.12 }), museum] })
  await open(page)
  const saved = () => db.tables.items!.find((i) => i.id === museum.id)
  await shownDay(page).getByRole('button', { name: 'Walk to Museum' }).click()
  await sheet(page).getByRole('combobox', { name: 'How' }).selectOption('taxi')
  await expect(sheet(page).getByRole('heading', { name: 'Taxi/Uber to Museum' })).toBeVisible()
  await expect(sheet(page).getByRole('link', { name: 'Route', exact: true })).toHaveAttribute('href', /origin=38.71%2C-9.12&destination=38.7%2C-9.1&travelmode=driving/)
  expect(saved()).toMatchObject({ travel_mode: 'taxi', travel_minutes: null })
  await sheet(page).getByRole('button', { name: 'Reset' }).click()
  await sheet(page).getByRole('button', { name: 'Reset?' }).click()
  await expect(sheet(page)).toHaveCount(0)
  // Back to a guess from the distance.
  await expect(shownDay(page).getByRole('button', { name: /^(Walk|Taxi\/Uber) to Museum \(approx/ })).toBeVisible()
  await expect(shownDay(page).getByRole('button', { name: /^Museum/ })).toBeVisible()
  expect(saved()).toMatchObject({ travel_mode: null })
})

test('a line under each event guesses the way to the next, and times show as a range', async ({ page }) => {
  const [cafe, tower] = [item({ title: 'Cafe', start_time: '11:00:00', end_time: '12:00:00', lat: 38.71, lng: -9.14 }), item({ title: 'Tower', start_time: '12:30:00', end_time: '13:30:00', lat: 38.69, lng: -9.21 })]
  const db = await fake(page, { items: [cafe, tower, item({ title: 'Free time', start_time: '15:00:00' })] })
  await open(page)
  await expect(shownDay(page).getByRole('button', { name: /^Tower/ })).toContainText('12:30 - 1:30')
  await expect(shownDay(page).locator('.way')).toHaveCount(1) // nobody said where the free time is
  const way = shownDay(page).getByRole('button', { name: 'Taxi/Uber to Tower (approx 15 min)' })
  await expect(shownDay(page).getByRole('link', { name: 'Route: Taxi/Uber to Tower, in Google Maps' })).toHaveAttribute('href', /origin=38.71%2C-9.14&destination=38.69%2C-9.21&travelmode=driving/)
  expect(db.writes, 'a guess is never saved').toEqual([])
  await way.click()
  await expect(sheet(page).getByRole('combobox', { name: 'How' })).toHaveValue('taxi')
  await sheet(page).getByRole('combobox', { name: 'How' }).selectOption('transit')
  await sheet(page).getByRole('button', { name: 'Close', exact: true }).click()
  await expect(shownDay(page).getByRole('button', { name: /^Transit to Tower \(approx/ })).toBeVisible()
  await shownDay(page).getByRole('checkbox', { name: 'Done: Transit to Tower' }).click()
  await expect.poll(() => db.tables.items!.find((i) => i.id === tower.id)!.crossed).toEqual(['way'])
})

test('the minutes and the way of a line the app added can be changed, also to a bag drop', async ({ page }) => {
  const cafe = item({ title: 'Cafe', start_time: '09:00:00', lat: 38.71, lng: -9.14 })
  const stay = item({ kind: 'lodging', title: 'Harbor hotel', bags_time: '10:00:00', start_time: '15:00:00', end_day: '2030-06-04', lat: 38.7, lng: -9.15 })
  const museum = item({ title: 'Museum', start_time: '11:00:00', lat: 38.71, lng: -9.16 })
  const db = await fake(page, { items: [cafe, stay, museum] })
  await open(page)
  const line = (name: RegExp) => shownDay(page).getByRole('button', { name })
  const time = sheet(page).getByRole('combobox', { name: 'Est. travel time' })
  const close = () => sheet(page).getByRole('button', { name: 'Close', exact: true }).click()
  const saved = (i: { id?: unknown }) => db.tables.items!.find((x) => x.id === i.id)!

  await line(/^Walk to Museum \(approx/).click()
  await expect(time.locator('option:checked')).toHaveText(/^About \d+ min$/)
  await time.selectOption('12 min')
  await expect(time).toHaveValue('12')
  await close()
  await expect(line(/^Walk to Museum \(12 min\)/)).toBeVisible()
  expect(saved(museum)).toMatchObject({ travel_mode: 'walk', ways: { event: { from: `${stay.id}-bags`, minutes: 12 } } })
  // Another way of going starts from the estimate again.
  await line(/^Walk to Museum/).click()
  await sheet(page).getByRole('combobox', { name: 'How' }).selectOption('taxi')
  await expect(time).toHaveValue('')
  await time.selectOption('7 min')
  await time.selectOption('')
  await expect(time).toHaveValue('')
  await sheet(page).getByRole('button', { name: 'Reset' }).click()
  await sheet(page).getByRole('button', { name: 'Reset?' }).click()
  await expect(line(/^Walk to Museum \(approx/)).toBeVisible()
  expect(saved(museum)).toMatchObject({ travel_mode: null, ways: {} })

  // The bag drop has its own, apart from the way to the check-in.
  await line(/^Walk to Drop bags at Harbor hotel/).click()
  await expect(sheet(page).getByRole('combobox', { name: 'Where to' })).toHaveCount(0)
  await sheet(page).getByRole('combobox', { name: 'How' }).selectOption('transit')
  await expect(sheet(page).getByRole('heading', { name: 'Transit to Harbor hotel' })).toBeVisible()
  await time.selectOption('9 min')
  await expect(time).toHaveValue('9')
  await close()
  await expect(line(/^Transit to Drop bags at Harbor hotel \(9 min\)/)).toBeVisible()
  expect(saved(stay)).toMatchObject({ travel_mode: null, ways: { bags: { from: cafe.id, mode: 'transit', minutes: 9 } } })
})

test('a stop with only an address is looked up once, so its line has a time', async ({ page }) => {
  const cafe = item({ title: 'Cafe', start_time: '09:00:00', lat: 38.71, lng: -9.14 })
  const museum = item({ title: 'Museum', start_time: '10:00:00', address: '5 Tile Street, Sampletown' })
  const db = await fake(page, { items: [cafe, museum] })
  let asked = 0
  await page.route('https://photon.komoot.io/**', (r) => { asked++; return r.fulfill({ json: { features: [{ geometry: { coordinates: [-9.145, 38.712] }, properties: { name: 'Tile Museum', housenumber: '5', street: 'Tile Street', city: 'Sampletown' } }] } }) })
  await open(page)
  await expect(shownDay(page).getByRole('button', { name: /^Walk to Museum \(approx/ })).toBeVisible()
  await expect.poll(() => db.tables.items!.find((i) => i.id === museum.id)).toMatchObject({ lat: 38.712, lng: -9.145 })
  await page.waitForTimeout(1800)
  expect(asked).toBe(1)
})

test('an event is deleted from its popup in two taps, and its file and cost stay', async ({ page }) => {
  const museum = item({ title: 'Museum', start_time: '10:00:00', address: 'Rua 1' })
  const db = await fake(page, { items: [museum], documents: [{ id: 'd', trip_id: TRIP, item_id: museum.id, kind: 'note', title: 'Ticket', visibility: 'shared', body: 'x', created_at: '2030-01-01T00:00:00Z' }], expenses: [cost('Museum', 20, [share(ME, 20, 20)])] })
  await open(page)
  await shownDay(page).getByRole('button', { name: /^Museum/ }).click()
  await sheet(page).getByRole('button', { name: 'Delete' }).click()
  await page.waitForTimeout(300)
  expect(db.tables.items, 'one tap deletes nothing').toHaveLength(1)
  await sheet(page).getByRole('button', { name: 'Sure?' }).click()
  await expect(sheet(page)).toHaveCount(0)
  await expect(shownDay(page).getByRole('button', { name: /^Museum/ })).toHaveCount(0)
  expect(db.writes.map((w) => [w.method, w.table])).toEqual([['DELETE', 'items']])
})

test('walking back somewhere is an entry that follows its event', async ({ page }) => {
  const stay = item({ kind: 'lodging', title: 'Sample flat', day: '2030-06-02', end_day: '2030-06-06', address: 'Rua 1', lat: 38.7, lng: -9.1 })
  const dinner = item({ title: 'Dinner', start_time: '19:00:00', lat: 38.71, lng: -9.12 })
  const db = await fake(page, { items: [stay, item({ title: 'Museum', start_time: '10:00:00', lat: 38.72, lng: -9.13 }), dinner, item({ title: 'Show', start_time: '21:00:00' })] })
  await open(page)
  await page.getByRole('button', { name: 'Monday, Jun 3', exact: true }).click()
  await page.getByRole('button', { name: 'Add travel', exact: true }).click()
  await expect(sheet(page).getByRole('textbox')).toHaveCount(0) // nothing to type
  await sheet(page).getByRole('combobox', { name: 'After' }).selectOption('Dinner')
  await expect(sheet(page).getByRole('combobox', { name: 'Where to' }).locator('option:checked')).toHaveText('Sample flat, your stay')
  await sheet(page).getByRole('button', { name: 'Add walk' }).click()
  await expect(sheet(page)).toHaveCount(0)
  const rows = () => shownDay(page).locator('.timeline :is(.name, .wayhead) > span:first-child').allTextContents()
  await expect.poll(rows).toEqual(['Museum', 'Walk to Dinner', 'Dinner', 'Walk back to Sample flat', 'Show'])
  await expect(shownDay(page).getByRole('link', { name: /Walk back to Sample flat/ })).toHaveAttribute('href', /origin=38.71%2C-9.12&destination=38.7%2C-9.1&travelmode=walking/)

  // Dinner moves, and the walk goes with it.
  await shownDay(page).getByRole('button', { name: /^Dinner/ }).click()
  await sheet(page).getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Starts').fill('22:00')
  await save(page).click()
  await expect.poll(rows).toEqual(['Museum', 'Show', 'Dinner', 'Walk back to Sample flat'])

  await shownDay(page).getByRole('button', { name: 'Walk back to Sample flat' }).click()
  await sheet(page).getByRole('combobox', { name: 'How' }).selectOption('taxi')
  await expect(sheet(page).getByRole('heading', { name: 'Taxi/Uber back to Sample flat' })).toBeVisible()
  await sheet(page).getByRole('combobox', { name: 'Where to' }).selectOption('Show, earlier today')
  await expect(sheet(page).getByRole('heading', { name: 'Taxi/Uber back to Show' })).toBeVisible()
  await sheet(page).getByRole('button', { name: 'Delete' }).click()
  await sheet(page).getByRole('button', { name: 'Really delete?' }).click()
  await expect.poll(rows).toEqual(['Museum', 'Show', 'Dinner'])
  expect(db.tables.items).toHaveLength(4)
})

test('details show on one short line under the name, and a waiting ticket has its icon', async ({ page }) => {
  const [castle, plain] = [item({ title: 'Castle', start_time: '11:00:00', end_time: '13:30:00', address: 'Gate street 4, Sampletown' }), item({ title: 'Walk around', start_time: '15:00:00' })]
  const doc = (over: object) => ({ trip_id: TRIP, item_id: castle.id, visibility: 'shared', created_at: '2030-01-01T00:00:00Z', ...over })
  await fake(page, { items: [castle, plain], documents: [doc({ id: 'f', kind: 'file', title: 'Ticket', mime_type: 'application/pdf' }), doc({ id: 'n', kind: 'note', title: 'Meet', body: `Meet at the north gate ${LONG}\nSecond line` })] })
  await open(page)
  const line = shownDay(page).getByRole('button', { name: /^Castle/ }).locator('small')
  await expect(line).toContainText('Meet at the north gate')
  await expect(line).not.toContainText('Second line')
  await expect(line.locator('svg')).toBeVisible()
  await expect(shownDay(page).getByRole('button', { name: /^Walk around/ }).locator('small')).toHaveCount(0)
  expect(new Set(await shownDay(page).locator('.timeline > li').evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().height))))).toEqual(new Set([56]))
  expect((await line.boundingBox())!.height, 'one line').toBeLessThan(22)
  await fits(page)
})

test('the files of a stay show on its bag drop, check-in and check-out', async ({ page }) => {
  const stay = item({ title: 'Harbor hotel', kind: 'lodging', start_time: '15:00:00', bags_time: '10:30:00', end_day: '2030-06-04', end_time: '11:00:00', address: '1 Sample Street' })
  await fake(page, { items: [stay], documents: [{ id: 'f', trip_id: TRIP, item_id: stay.id, visibility: 'shared', created_at: '2030-01-01T00:00:00Z', kind: 'file', title: 'Reservation', mime_type: 'application/pdf' }] })
  await open(page)
  const check = async (name: RegExp) => {
    const row = shownDay(page).getByRole('button', { name })
    await expect(row.locator('small svg')).toBeVisible()
    await row.click()
    await expect(page.getByRole('dialog').getByText('Reservation')).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  await check(/^Drop bags at/)
  await check(/^Check in at/)
  await page.locator('.days').getByRole('button', { name: 'Tuesday, Jun 4' }).click()
  await check(/^Check out of/)
})

test('the evening before a check-out says when to set the alarm, and the time can change', async ({ page }) => {
  const db = await fake(page, { items: [item({ title: 'Harbor hotel', kind: 'lodging', start_time: '15:00:00', end_day: '2030-06-05', end_time: '09:00:00' })] })
  await open(page)
  await page.locator('.days').getByRole('button', { name: 'Tuesday, Jun 4' }).click()
  await page.locator('.extras summary').filter({ hasText: 'Easy to forget' }).click()
  const row = page.locator('.hints li').filter({ hasText: 'Set alarm for' })
  await expect(row).toContainText('Set alarm for 8:00 AM')
  await expect(row).toContainText('1 h before you check out at 9:00 AM. Set it on your phone.')
  await fits(page)
  await row.getByLabel('Alarm time').fill('07:30')
  await expect(row).toContainText('Set alarm for 7:30 AM')
  await expect(row).toContainText('1 h 30 min before')
  expect(db.tables.alarms).toMatchObject([{ day: '2030-06-05', minutes_before: 90 }])
  await row.getByLabel('Alarm time').fill('10:00')
  await expect(row.getByRole('alert')).toContainText('after the first thing')
  await expect(row).toContainText('Set alarm for 7:30 AM')
  await row.getByRole('button', { name: 'Done: Set alarm for 7:30 AM' }).click()
  await expect(row).toHaveCount(0)
})
