import { expect, test, type Page } from '@playwright/test'
import { cost, fake, flight, FRIEND, item, ME, share, trip, TRIP } from './fake.ts'

const doc = (id: string, title: string, over = {}) => ({ id, trip_id: TRIP, item_id: null, kind: 'file', title, mime_type: 'application/pdf', path: `x/${id}`, url: null, body: null, visibility: 'shared', created_by: ME, created_at: id, ...over })
// A small PDF with this many pages. Its font is not inside it, like many real tickets.
function pdf(pages: number) {
  const parts = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${pages}/Kids[${Array.from({ length: pages }, () => '3 0 R').join(' ')}]>>`,
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 300]/Contents 4 0 R/Resources<</Font<</F 5 0 R>>>>>>', '<</Length 38>>stream\nBT /F 40 Tf 10 200 Td (TICKET) Tj ET   \nendstream', '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']
  let text = '%PDF-1.4\n'
  const at = parts.map((p, n) => { const start = text.length; text += `${n + 1} 0 obj${p}endobj\n`; return start })
  const xref = text.length
  return Buffer.from(`${text}xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`)
}
const paper = (page: Page) => page.locator('.paper')
const printed = (page: Page) => page.evaluate(() => (window as unknown as { printed: number }).printed)
const choose = (page: Page, name: string) => page.getByRole('dialog', { name: 'Print', exact: true }).getByRole('button', { name }).click()

async function open(page: Page, tables: Parameters<typeof fake>[1], opens = true) {
  await page.addInitScript((opens) => {
    Object.assign(window, { printed: 0, print: () => { (window as unknown as { printed: number }).printed++; if (opens) window.dispatchEvent(new Event('beforeprint')) } })
  }, opens)
  await fake(page, tables)
  await page.goto(`trip/${TRIP}?tab=documents`)
  await page.getByRole('button', { name: 'Offline, calendar and print' }).click()
  await page.getByRole('button', { name: 'Print or save as PDF' }).click()
}

test('the itinerary prints every day with its places, and never a booking code', async ({ page }) => {
  const fly = item({ kind: 'flight', title: 'Flight' })
  await open(page, {
    trips: [trip()],
    trip_cities: ['Lisbon', 'Porto'].map((name, n) => ({ id: name, trip_id: TRIP, name, position: n, arrive_on: `2030-06-0${3 + n}`, leave_on: `2030-06-0${4 + n}`, time_zone: null,
      photo_url: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${name}.jpg/1280px-${name}.jpg`, photo_page: `https://commons.wikimedia.org/wiki/File:${name}.jpg`, photo_credit: 'Pat Sample, CC BY 4.0' })),
    items: [fly, item({ title: 'Castle', start_time: '10:00', address: '1 Hill Road', notes: 'Bring water' }), item({ title: 'Museum', day: '2030-06-05', plan: 'B' }), item({ title: 'Tile class', day: null })],
    flights: [flight(fly.id)], reservations: [{ id: 'r', item_id: fly.id, traveler_id: ME, provider: 'Air', confirmation_code: 'SECRET1', seat: null }],
  })
  await expect(page.getByRole('dialog', { name: 'Print', exact: true }).getByRole('listitem')).toHaveText(['Itinerary', 'Costs', 'Saved documents'])
  // Only the first photo loads.
  await page.route(/upload\.wikimedia.*Lisbon/, (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3"/>' }))
  await choose(page, 'Itinerary')
  await expect.poll(() => printed(page)).toBe(1)
  await expect(page.getByRole('status').last()).toContainText('drawings took their place')
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('#root')).toBeHidden()
  for (const text of ['Monday, Jun 3', 'Tuesday, Jun 4', 'Wednesday, Jun 5', 'Thursday, Jun 6', 'Castle', '1 Hill Road', 'Bring water', 'Plan B: Museum', 'Tile class', 'Pat Sample, CC BY 4.0']) await expect(paper(page)).toContainText(text)
  await expect(paper(page).locator('.paperhead figure')).toHaveCount(2)
  await expect(paper(page).locator('.paperhead img')).toHaveCount(1)
  await expect(paper(page)).not.toContainText('SECRET1')
  // Again, without loading anything.
  await page.emulateMedia({ media: 'screen' })
  await choose(page, 'Itinerary')
  expect(await printed(page)).toBe(2)
})

test('costs print with full names, totals and what is still owed', async ({ page }) => {
  await open(page, { expenses: [cost('Casa Azul', 100, [share(ME, 50, 100), share(FRIEND, 50)]), cost('Wine tour', 30, [share(ME, 15), share(FRIEND, 15)], { charged: false })] })
  await choose(page, 'Costs')
  await expect.poll(() => printed(page)).toBe(1)
  await page.emulateMedia({ media: 'print' })
  for (const text of ['Alex Sample paid', 'Not paid yet', 'Total$130.00', 'Sam Sample owes Alex Sample$50.00']) await expect(paper(page)).toContainText(text)
  await expect(paper(page)).not.toContainText('You')
})

test('saved documents print page by page, and one that will not open is named', async ({ page }) => {
  const files: Record<string, Buffer> = { a: pdf(2), b: Buffer.from('%PDF-1.4 broken') }
  const problems: string[] = []
  page.on('console', (m) => { if (/Content Security|standard font/i.test(m.text())) problems.push(m.text()) })
  await open(page, { documents: [doc('a', 'Castle tickets'), doc('b', 'Old voucher', { visibility: 'private' }), doc('n', 'Wifi', { kind: 'note', path: null, mime_type: null, body: 'Wifi\nSample network' })] })
  await page.route(/x\/[ab]$/, (r) => r.fulfill({ headers: { 'access-control-allow-origin': '*' }, body: files[r.request().url().at(-1)!] }))
  await expect(page.getByRole('status').last()).toContainText('only you can see')
  await choose(page, 'Saved documents')
  await expect.poll(() => printed(page), { timeout: 15_000 }).toBe(1)
  await expect(page.getByRole('status').last()).toContainText("Couldn't include Old voucher.")
  await page.emulateMedia({ media: 'print' })
  const pages = paper(page).locator('.paperfile img')
  await expect(pages).toHaveCount(2)
  // Upright like the original, and with the ticket's words drawn on it.
  const [wide, tall, dark] = await pages.first().evaluate((i: HTMLImageElement) => {
    const c = Object.assign(document.createElement('canvas'), { width: i.naturalWidth, height: i.naturalHeight })
    const g = c.getContext('2d')!
    g.drawImage(i, 0, 0)
    return [c.width, c.height, g.getImageData(0, 0, c.width, c.height).data.filter((v, n) => n % 4 === 0 && v < 60).length]
  })
  expect(tall).toBe(2200)
  expect(wide).toBe(1467)
  expect(dark).toBeGreaterThan(10_000)
  await expect(paper(page)).toContainText('Sample network')
  expect(problems).toEqual([])
})

test('it says so when there is nothing to print, or when no print window opens', async ({ page }) => {
  await open(page, { items: [item({ title: 'Castle' })] }, false)
  await choose(page, 'Costs')
  await expect(page.getByRole('status').last()).toHaveText('There are no costs to print yet.')
  await choose(page, 'Saved documents')
  await expect(page.getByRole('status').last()).toHaveText('There are no documents to print yet.')
  expect(await printed(page)).toBe(0)
  await choose(page, 'Itinerary')
  await expect(page.getByRole('status').last()).toContainText("The print window didn't open.", { timeout: 6000 })
})
