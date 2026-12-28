import { expect, test, type Page } from '@playwright/test'
import { fake, ME, TRIP } from './fake.ts'

// The main photo goes round a trip's destinations. Time is faked, so nothing waits.
const photo = (n: string) => `https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/${n}.jpg/1280px-${n}.jpg`
const city = (name: string, position: number) => ({
  id: name, trip_id: TRIP, name, position, time_zone: null, arrive_on: null, leave_on: null,
  photo_url: photo(name), photo_page: `https://commons.wikimedia.org/wiki/File:${name}.jpg`, photo_credit: `Author of ${name}, CC BY 4.0`,
})
const cities = [city('Rome', 1), city('Broken', 2), city('Oslo', 3)]
const COLORS: Record<string, string> = { Rome: '#b5651d', Oslo: '#2f6f8f' }

async function start(page: Page, tables: object = {}, reducedMotion: 'reduce' | 'no-preference' = 'no-preference') {
  await page.emulateMedia({ reducedMotion })
  await page.clock.install()
  await fake(page, { trip_cities: cities, ...tables })
  await page.route(/thumb\.wikimedia/, (route) => {
    const color = Object.entries(COLORS).find(([n]) => route.request().url().includes(n))?.[1]
    return color ? route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="40"><path fill="${color}" d="M0 0h64v40H0z"/></svg>` }) : route.abort()
  })
}
const credit = (page: Page) => page.locator('.credit')

for (const where of ['the trip page', 'the trip list']) {
  test(`the cover on ${where} moves on to the next place and comes back`, async ({ page }) => {
    await start(page)
    await page.goto(where === 'the trip page' ? `trip/${TRIP}` : '')
    await expect(credit(page)).toContainText('Rome')
    await page.clock.runFor(8100)
    // Broken never loads, so it is skipped.
    await expect(credit(page)).toContainText('Oslo')
    await expect(credit(page)).toHaveAttribute('href', /Oslo/)
    await expect(page.locator('.slides img')).toHaveCount(1) // the old photo leaves after the fade
    await expect(page.locator('.slides img')).toHaveAttribute('src', /Oslo/)
    await page.clock.runFor(8100)
    await expect(credit(page)).toContainText('Rome')
  })
}

test('the cover waits while the app is in the background', async ({ page }) => {
  await start(page)
  await page.goto(`trip/${TRIP}`)
  await expect(credit(page)).toContainText('Rome')
  const hide = (hidden: boolean) => page.evaluate((h) => { Object.defineProperty(document, 'hidden', { value: h, configurable: true }); document.dispatchEvent(new Event('visibilitychange')) }, hidden)
  await hide(true)
  await page.clock.runFor(60_000)
  await expect(credit(page)).toContainText('Rome')
  await hide(false)
  await page.clock.runFor(8100)
  await expect(credit(page)).toContainText('Oslo')
})

test('the cover holds still with Reduce Motion on', async ({ page }) => {
  await start(page, {}, 'reduce')
  await page.goto(`trip/${TRIP}`)
  await expect(credit(page)).toContainText('Rome')
  await page.clock.runFor(60_000)
  await expect(credit(page)).toContainText('Rome')
})

test('an uploaded cover stays put', async ({ page }) => {
  const image = 'data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA=='
  await start(page, { trip_covers: [{ trip_id: TRIP, image }] })
  await page.goto(`trip/${TRIP}`)
  await expect(page.locator('.hero img.cover')).toHaveAttribute('src', image)
  await page.clock.runFor(60_000)
  await expect(page.locator('.hero img.cover')).toHaveAttribute('src', image)
  await expect(credit(page)).toHaveCount(0)
})

for (const width of [320, 393, 440]) test(`nothing covers a long photo credit ${width} wide, however many people are on the trip`, async ({ page }) => {
  await page.setViewportSize({ width, height: 800 })
  await start(page, {
    trip_cities: [{ ...cities[0]!, name: 'San Lorenzo de El Escorial', photo_credit: 'A Photographer With Quite a Long Name from Some Far Away Place, CC BY-SA 4.0' }],
    trip_members: ['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Flo'].map((name, n) => ({ trip_id: TRIP, user_id: n ? `u${n}` : ME, role: n ? 'viewer' : 'owner', profiles: { display_name: name } })),
  })
  await page.goto(`trip/${TRIP}`)
  await expect(credit(page)).toBeVisible()
  await expect(page.locator('.who')).toContainText('+3')
  const box = (await credit(page).boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(width)
  for (const other of await page.locator('.hero :is(.round, .who, h1, .title > p), .quick button').all()) {
    const o = (await other.boundingBox())!
    expect(o.x < box.x + box.width && box.x < o.x + o.width && o.y < box.y + box.height && box.y < o.y + o.height, await other.textContent() ?? '').toBe(false)
  }
})
