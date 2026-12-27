import { expect, test, type Page } from '@playwright/test'
import { fake, TRIP } from './fake.ts'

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
