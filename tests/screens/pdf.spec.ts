import { writeFileSync } from 'node:fs'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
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
const choose = (page: Page, name: string) => page.getByRole('dialog', { name: 'Open as PDF' }).getByRole('button', { name }).click()
type Seen = { drawn: string[]; files: File[] }

// Keeps the words drawn and the files made, since a page of the PDF is one picture.
async function open(page: Page, tables: Parameters<typeof fake>[1]) {
  await page.addInitScript(() => {
    const seen: Seen = { drawn: [], files: [] }
    Object.assign(window, { seen })
    const fill = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (...a) { seen.drawn.push(a[0]); fill.apply(this, a) }
    const make = URL.createObjectURL
    URL.createObjectURL = (o) => { if (o instanceof File) seen.files.push(o); return make(o) }
  })
  await fake(page, tables)
  await page.goto(`trip/${TRIP}?tab=documents`)
  await page.getByRole('button', { name: 'Offline, calendar and PDF' }).click()
  await page.getByRole('button', { name: 'Open as PDF' }).click()
}
const words = (page: Page) => page.evaluate(() => (window as unknown as { seen: Seen }).seen.drawn.join('\n'))
// Reads the finished file back with another program than the one that wrote it.
async function made(page: Page) {
  // Copied out as text: a list of millions of numbers took half a minute.
  const { data, ...about } = await page.evaluate(async () => {
    const f = (window as unknown as { seen: Seen }).seen.files.at(-1)!
    const data = await new Promise<string>((done) => { const r = new FileReader(); r.onload = () => done(String(r.result)); r.readAsDataURL(f) })
    return { name: f.name, type: f.type, data }
  })
  const file = { ...about, bytes: Buffer.from(data.slice(data.indexOf(',') + 1), 'base64') }
  if (process.env.KEEP_PDF) writeFileSync(`${process.env.KEEP_PDF}/${file.name}`, file.bytes)
  const pdf = await getDocument({ data: new Uint8Array(file.bytes), stopAtErrors: true, verbosity: 0 }).promise
  const pages = await Promise.all(Array.from({ length: pdf.numPages }, async (_, n) => {
    const p = await pdf.getPage(n + 1)
    return { size: p.view.slice(2), pictures: (await p.getOperatorList()).fnArray.length, links: (await p.getAnnotations()).map((a) => a.url as string) }
  }))
  return { ...file, title: ((await pdf.getMetadata()).info as { Title: string }).Title, pages }
}

test('the itinerary opens as a PDF with every day and its places, and never a booking code', async ({ page }) => {
  const fly = item({ kind: 'flight', title: 'Flight' })
  await open(page, {
    trips: [trip({ title: 'Été (two\\three) 夏' })],
    trip_cities: ['Lisbon', 'Porto'].map((name, n) => ({ id: name, trip_id: TRIP, name, position: n, arrive_on: `2030-06-0${3 + n}`, leave_on: `2030-06-0${4 + n}`, time_zone: null,
      photo_url: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${name}.jpg/1280px-${name}.jpg`, photo_page: `https://commons.wikimedia.org/wiki/File:${name}.jpg`, photo_credit: 'Pat Sample, CC BY 4.0' })),
    items: [fly, item({ title: 'Castle', start_time: '10:00', address: '1 Hill Road', notes: 'Bring water' }), item({ title: 'Museum', day: '2030-06-05', plan: 'B' }), item({ title: 'Tile class', day: null })],
    flights: [flight(fly.id)], reservations: [{ id: 'r', item_id: fly.id, traveler_id: ME, provider: 'Air', confirmation_code: 'SECRET1', seat: null }],
  })
  await expect(page.getByRole('dialog', { name: 'Open as PDF' }).getByRole('listitem')).toHaveText(['Itinerary', 'Costs', 'Saved documents'])
  // Only the first photo loads. Like the real one, it allows other sites to use it.
  await page.route(/upload\.wikimedia.*Lisbon/, (r) => r.fulfill({ headers: { 'access-control-allow-origin': '*' }, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><path fill="#38a" d="M0 0h400v300H0z"/></svg>' }))
  await choose(page, 'Itinerary')
  const sheet = page.getByRole('dialog', { name: 'Itinerary' })
  await expect(sheet.getByRole('status')).toContainText('drawings took their place')
  await expect(sheet.getByRole('link', { name: 'Open' })).toHaveAttribute('href', /^blob:/)
  await expect(sheet.getByRole('link', { name: 'Open' })).toBeInViewport()
  await expect.poll(() => sheet.getByAltText('First page').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1836)
  const text = await words(page)
  for (const t of ['Monday, Jun 3', 'Tuesday, Jun 4', 'Wednesday, Jun 5', 'Thursday, Jun 6', 'Castle', '10:00 AM', '1 Hill Road', 'Bring water', 'Plan B: Museum', 'Tile class', 'Lisbon: Pat Sample, CC BY 4.0']) expect(text).toContain(t)
  expect(text).not.toContain('SECRET1')
  expect(text).not.toContain('Porto: Pat')
  const file = await made(page)
  expect(file.type).toBe('application/pdf')
  expect(file.name).toBe('Été two three 夏 itinerary.pdf')
  expect(file.title).toBe('Été (two\\three) 夏 itinerary')
  // The cover, then the days.
  expect(file.pages.map((p) => p.size)).toEqual([[612, 792], [612, 792], [612, 792]])
  expect(file.pages.every((p) => p.pictures > 0)).toBe(true)
  const links = file.pages.flatMap((p) => p.links)
  expect(links).toContain('https://www.google.com/maps/search/?api=1&query=Castle%2C%201%20Hill%20Road')
  expect(links).toContain('https://commons.wikimedia.org/wiki/File:Lisbon.jpg')
  // Closing it goes back to the choices.
  await sheet.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('dialog', { name: 'Open as PDF' })).toBeVisible()
})

test('a long trip flows over pages with nothing lost', async ({ page }) => {
  await open(page, { items: Array.from({ length: 60 }, (_, n) => item({ title: `Stop number ${n}`, notes: n === 7 ? 'Long words '.repeat(900) + 'the end' : 'x'.repeat(300), start_time: `${String(8 + n % 12).padStart(2, '0')}:00` })) })
  await choose(page, 'Itinerary')
  await expect(page.getByRole('dialog', { name: 'Itinerary' })).toBeVisible({ timeout: 20_000 })
  const text = await words(page)
  for (let n = 0; n < 60; n++) expect(text).toContain(`Stop number ${n}\n`)
  expect(text).toMatch(/the end/)
  expect((await made(page)).pages.length).toBeGreaterThan(8)
})

test('costs open as a PDF with full names, totals and what is still owed', async ({ page }) => {
  await open(page, { expenses: [cost('Casa Azul', 100, [share(ME, 50, 100), share(FRIEND, 50)]), cost('Wine tour', 30, [share(ME, 15), share(FRIEND, 15)], { charged: false })] })
  await choose(page, 'Costs')
  await expect(page.getByRole('dialog', { name: 'Costs' }).getByRole('link', { name: 'Open' })).toBeVisible()
  const text = await words(page)
  for (const t of ['Alex Sample paid', 'Not paid yet', 'Total', '$130.00', 'Sam Sample owes Alex Sample', '$50.00']) expect(text).toContain(t)
  expect(text).not.toContain('You')
  expect((await made(page)).pages).toHaveLength(1)
})

test('saved documents open as one PDF, and one that will not open is named', async ({ page }) => {
  const files: Record<string, Buffer> = { a: pdf(2), b: Buffer.from('%PDF-1.4 broken') }
  const problems: string[] = []
  page.on('console', (m) => { if (/Content Security|standard font/i.test(m.text())) problems.push(m.text()) })
  await open(page, { documents: [doc('a', 'Castle tickets'), doc('b', 'Old voucher', { visibility: 'private' }), doc('n', 'Wifi', { kind: 'note', path: null, mime_type: null, body: 'Wifi\nSample network' }),
    doc('l', 'Bad link', { kind: 'link', path: null, mime_type: null, url: 'javascript:alert(1)' }), doc('k', 'Tour', { kind: 'link', path: null, mime_type: null, url: 'https://example.com/a(b)' })] })
  await page.route(/x\/[ab]$/, (r) => r.fulfill({ headers: { 'access-control-allow-origin': '*' }, body: files[r.request().url().at(-1)!] }))
  await expect(page.getByRole('status').last()).toContainText('only you can see')
  await choose(page, 'Saved documents')
  const sheet = page.getByRole('dialog', { name: 'Saved documents' })
  await expect(sheet.getByRole('status')).toContainText("Couldn't include Old voucher.", { timeout: 15_000 })
  // Upright like the original, and with the ticket's words drawn on it.
  const [wide, tall, dark] = await sheet.getByAltText('First page').evaluate(async (i: HTMLImageElement) => {
    await i.decode()
    const c = Object.assign(document.createElement('canvas'), { width: i.naturalWidth, height: i.naturalHeight })
    const g = c.getContext('2d')!
    g.drawImage(i, 0, 0)
    return [c.width, c.height, g.getImageData(0, 0, c.width, c.height).data.filter((v, n) => n % 4 === 0 && v < 60).length]
  })
  expect(tall).toBe(2256) // Its name sits above it.
  expect(wide).toBe(1467)
  expect(dark).toBeGreaterThan(10_000)
  const text = await words(page)
  for (const t of ['Castle tickets', 'Sample network', 'https://example.com/a(b)']) expect(text).toContain(t)
  const { pages } = await made(page)
  expect(pages).toHaveLength(3)
  expect(pages.flatMap((p) => p.links)).toEqual(['https://example.com/a(b)'])
  expect(problems).toEqual([])
})

test('it says so when there is nothing to open', async ({ page }) => {
  await open(page, { items: [item({ title: 'Castle' })] })
  await choose(page, 'Costs')
  await expect(page.getByRole('status').last()).toHaveText('There are no costs yet.')
  await choose(page, 'Saved documents')
  await expect(page.getByRole('status').last()).toHaveText('There are no documents yet.')
})

test('an installed app opens the PDF from its share menu, like a saved document', async ({ page }) => {
  await page.addInitScript(() => {
    const match = window.matchMedia.bind(window)
    window.matchMedia = (q) => /standalone|coarse/.test(q) ? Object.assign(new EventTarget(), { matches: true, media: q }) as MediaQueryList : match(q)
    Object.assign(navigator, { canShare: () => true, share: (d: ShareData) => { Object.assign(window, { shared: d.files![0]!.name }); return Promise.resolve() } })
  })
  await open(page, { items: [item({ title: 'Castle' })] })
  await choose(page, 'Itinerary')
  await page.getByRole('dialog', { name: 'Itinerary' }).getByRole('button', { name: 'Open or share' }).click()
  expect(await page.evaluate(() => (window as unknown as { shared: string }).shared)).toBe('Sample trip itinerary.pdf')
})
