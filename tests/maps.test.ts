// Run with `npm run test:unit`. Made-up links only: never paste a real plan here.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { looksLikeLink, parseLink, parsePosition } from '../src/maps/links.ts'
import { fromNominatim, fromPhoton, searchPlaces } from '../src/maps/places.ts'
import { directionsUrl, legEstimate, routeLegs, routeStops, type Stop } from '../src/maps/routes.ts'

const stop = (title: string, lat: number | null, lng: number | null, more: Partial<Stop> = {}): Stop => ({ title, address: null, lat, lng, ...more })
const line = (n: number, more: Partial<Stop> = {}) => Array.from({ length: n }, (_, i) => stop(`S${i + 1}`, 10 + i / 100, 20, more))
const params = (url: string) => new URL(url).searchParams

test('place link: name and pin, not the screen centre, and no tracking', () => {
  const p = parseLink('https://www.google.com/maps/place/Caf%C3%A9+Example/@48.9,2.9,16z/data=!3m1!4b1!4m6!3m5!1s0x1:0x2!8m2!3d48.8012345!4d-2.3012345!16s?entry=ttu&g_ep=abc')
  assert.equal(p?.title, 'Café Example')
  assert.deepEqual([p?.lat, p?.lng], [48.8012345, -2.3012345])
  assert.ok(!p?.url.includes('entry=') && p?.url.includes('!3d48.8012345'))
})
test('place link without a pin has no position', () => {
  assert.equal(parseLink('https://www.google.com/maps/place/Somewhere/@48.9,2.9,16z')?.lat, undefined)
})
test('directions to one place give its name, address and position', () => {
  const p = parseLink('https://www.google.com/maps/dir//Example+Airport+(EXA),+1+Runway+Rd,+Sampletown/@1,2,16z/data=!4m8!1m0!1m5!1m1!1s0x1:0x2!2m2!1d2.5!2d41.5!3e2?entry=ttu')
  assert.deepEqual([p?.title, p?.address, p?.lat, p?.lng], ['Example Airport (EXA)', '1 Runway Rd, Sampletown', 41.5, 2.5])
})
test('directions through several places are not one place', () => {
  const p = parseLink('https://www.google.com/maps/dir/One/Two/Three/@1,2,3z/data=!2m2!1d2.5!2d41.5')
  assert.deepEqual([p?.title, p?.lat], [undefined, undefined])
})
test('Google search and redirect links keep only what was searched', () => {
  assert.deepEqual(parseLink('https://www.google.com/search?q=sample+museum+&sca_esv=1&ved=2&gs_lp=3'), { url: 'https://www.google.com/search?q=sample%20museum%20', from: 'google', title: 'sample museum' })
  assert.equal(parseLink('https://www.google.com/url?q=https%3A%2F%2Fexample.com%2Fa&sa=D')?.url, 'https://example.com/a')
})
test('short links are kept and named as unreadable', () => {
  for (const u of ['https://maps.app.goo.gl/abc123', 'https://share.google/abc123']) assert.deepEqual(parseLink(`${u}?g_st=ic`), { url: u, from: 'short' })
})
test('Airbnb keeps the stay, Viator gives a title, others lose tracking only', () => {
  assert.equal(parseLink('https://www.airbnb.com/rooms/1?unique_share_id=x&check_in=2030-06-01&s=76')?.url, 'https://www.airbnb.com/rooms/1?check_in=2030-06-01')
  const v = parseLink('see https://www.viator.com/tours/Sampletown/Old-Town-Walk/d1-2P3?mcid=9 - $10, 3pm')
  assert.deepEqual([v?.url, v?.title], ['https://www.viator.com/tours/Sampletown/Old-Town-Walk/d1-2P3', 'Old Town Walk'])
  assert.equal(parseLink('https://example.com/a?id=7&utm_source=x&fbclid=y')?.url, 'https://example.com/a?id=7')
})
test('lookalike hosts, scripts, logins and broken escapes are safe', () => {
  assert.equal(parseLink('https://google.com.evil.example/maps/place/X/data=!3d1.0!4d2.0')?.from, 'other')
  assert.equal(parseLink('https://notairbnb.com/rooms/1')?.from, 'other')
  assert.equal(parseLink('javascript:alert(1)'), null)
  assert.equal(parseLink('https://user:pw@example.com/'), null)
  assert.equal(parseLink('https://www.google.com/maps/place/100%25+%E0%A4%A/data=!3d1.0!4d2.0')?.lat, 1)
  assert.equal(parseLink('https://www.google.com/maps/place/X/data=!3d95.0!4d2.0')?.lat, undefined)
})
test('typed coordinates', () => {
  assert.deepEqual(parsePosition(' 41.5, -2.25 '), { lat: 41.5, lng: -2.25 })
  assert.equal(parsePosition('95, 2'), undefined)
  assert.equal(parsePosition('12 Main St, 4'), undefined)
})

test('stops without a place are skipped, repeats in a row merge, a later return stays', () => {
  const hotel = stop('Hotel', 1, 1)
  const s = routeStops([hotel, stop('Rest', null, null), { ...hotel, title: 'Check in' }, stop('Museum', 2, 2), hotel])
  assert.deepEqual(s.map((x) => x.title), ['Hotel', 'Museum', 'Hotel'])
})
test('12 stops split into links that join up and stay inside the limit', () => {
  for (const [max, want] of [[5, [[1, 5], [5, 9], [9, 12]]], [11, [[1, 11], [11, 12]]]] as const) {
    const legs = routeLegs(line(12), max)
    assert.deepEqual(legs.map((l) => [l.from, l.to]), want)
    for (const l of legs) assert.ok((params(l.url).get('waypoints')?.split('|').length ?? 0) <= max - 2)
  }
})
test('transit goes two at a time, and a change of travel starts a new link', () => {
  assert.equal(routeLegs(line(4), 11, 'transit').length, 3)
  const day = line(5)
  day[1]!.travel_mode = 'taxi'
  assert.deepEqual(routeLegs(day, 11).map((l) => [l.mode, l.from, l.to]), [['driving', 1, 2], ['walking', 2, 5]])
  assert.equal(routeLegs(day, 11, 'walk').length, 1)
})
test('very long addresses split before the link gets too long, losing no stop', () => {
  const legs = routeLegs(line(9).map((s, i) => ({ ...s, lat: null, lng: null, address: `${i} ${'é'.repeat(100)}` })), 11)
  assert.ok(legs.length > 1 && legs.every((l) => l.url.length <= 2048))
  assert.equal(legs[0]!.from, 1)
  assert.equal(legs.at(-1)!.to, 9)
  legs.slice(1).forEach((l, i) => assert.equal(l.from, legs[i]!.to))
})
test('titles never reach Google as a place, and separators are escaped', () => {
  const url = directionsUrl([stop('Dinner!', 1, 2), stop('b', 3, 4), stop('c', null, null, { address: '1 Main St' })], 'bike')
  assert.ok(!url.includes('Dinner') && url.includes('waypoints=3%2C4'))
  assert.equal(params(url).get('travelmode'), 'bicycling')
})
test('walking estimate', () => {
  const e = legEstimate(stop('a', 0, 0), stop('b', 0, 0.01))!
  assert.ok(Math.abs(e.km - 1.446) < 0.01 && e.walkMinutes === 18)
  assert.equal(legEstimate(stop('a', 0, 0), stop('b', null, null)), null)
})

const photon = { features: [{ geometry: { coordinates: [2.5, 41.5] }, properties: { name: 'Sample Cafe', street: 'Main St', housenumber: '4', postcode: '111', city: 'Sampletown', country: 'Nowhere' } }, { geometry: {} }] }
const nominatim = [{ lat: '41.5', lon: '2.5', name: 'Sample Cafe', display_name: 'Sample Cafe, 4, Main St, Sampletown' }, { name: 'No position' }]
test('search results from either service become the same kind of place', () => {
  assert.deepEqual(fromPhoton(photon.features[0]!), { title: 'Sample Cafe', address: 'Main St 4, 111 Sampletown, Nowhere', lat: 41.5, lng: 2.5 })
  assert.deepEqual(fromNominatim(nominatim[0]!), { title: 'Sample Cafe', address: '4, Main St, Sampletown', lat: 41.5, lng: 2.5 })
  assert.deepEqual([fromPhoton(photon.features[1]!), fromNominatim(nominatim[1]!)], [null, null])
})
test('Nominatim is only asked when Photon fails, never after a cancel, and answers are reused', async (t) => {
  const asked: string[] = []
  let photonUp = false
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    asked.push(new URL(url).hostname)
    if (!url.includes('photon')) return Response.json(nominatim)
    if (!photonUp) throw new TypeError('down')
    return Response.json(photon)
  })
  const on = new AbortController().signal
  assert.equal((await searchPlaces('one', { lat: 41.52, lng: 2.51 }, on)).length, 1)
  assert.deepEqual(asked, ['photon.komoot.io', 'nominatim.openstreetmap.org'])
  await searchPlaces('one ', { lat: 41.52, lng: 2.51 }, on)
  assert.equal(asked.length, 2)
  photonUp = true
  await searchPlaces('two', undefined, on)
  assert.equal(asked.at(-1), 'photon.komoot.io')
  photonUp = false
  await assert.rejects(searchPlaces('three', undefined, AbortSignal.abort()))
  assert.equal(asked.at(-1), 'photon.komoot.io')
})

test('a web address is told apart from a place name', () => {
  for (const link of ['https://example.com', 'see http://user:sample@example.com/a', 'www.example.com', 'example.com/a', 'example.com?code=1', 'example.com:8080/a', 'ftp://example.com/a']) assert.ok(looksLikeLink(link), link)
  for (const name of ['Sample Cafe', 'St. Mary / Old Town', 'Bar 24/7', 'Cafe No.5', 'No. 5/7 Main St.', 'What? Wine Bar', '41.5, 2.5', 'Hotel.com']) assert.ok(!looksLikeLink(name), name)
})
