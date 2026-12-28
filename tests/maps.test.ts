// Run with `npm run test:unit`. Made-up links only: never paste a real plan here.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { looksLikeLink, parseLink, parsePosition } from '../src/maps/links.ts'
import { nearOn, typedAddress } from '../src/maps/near.ts'
import { findStop, fromNominatim, fromPhoton, searchPlaces } from '../src/maps/places.ts'
import { directionsUrl, fullAddress, hasHouseNumber, legEstimate, placeText, routeParts, routeStops, travelMinutes, type Stop } from '../src/maps/routes.ts'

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
    const legs = routeParts(line(12), max, 'walk')
    assert.deepEqual(legs.map((l) => [l.from, l.to]), want)
    for (const l of legs) assert.ok((params(l.url).get('waypoints')?.split('|').length ?? 0) <= max - 2)
  }
})
test('transit goes two at a time', () => {
  assert.equal(routeParts(line(4), 11, 'transit').length, 3)
})
test('very long addresses split before the link gets too long, losing no stop', () => {
  const legs = routeParts(line(9).map((s, i) => ({ ...s, lat: null, lng: null, address: `${i} ${'é'.repeat(100)}` })), 11, 'walk')
  assert.ok(legs.length > 1 && legs.every((l) => l.url.length <= 2048))
  assert.equal(legs[0]!.from, 1)
  assert.equal(legs.at(-1)!.to, 9)
  legs.slice(1).forEach((l, i) => assert.equal(l.from, legs[i]!.to))
})
test('Google gets the address, or the name with it when the address only names the area', () => {
  const at = (title: string, address: string | null, lat: number | null = 1) => placeText(stop(title, lat, lat && 2, { address }))
  const full = '12 Example St, 10001 Sampletown'
  // A full address is never mixed with what someone typed as a title.
  for (const title of ['Check in', 'My flat', 'Sample Museum']) assert.equal(at(title, full), full)
  for (const title of ['Sample Museum', 'Lunch @ Sample Museum', 'Walk back to the Sample Museum', 'Visit Sample Museum'])
    assert.equal(at(title, 'Old Quarter, 10001 Sampletown'), 'Sample Museum, Old Quarter, 10001 Sampletown', title)
  assert.equal(at('Gaming night', 'Gaming Night, Old Quarter'), 'Gaming Night, Old Quarter')
  assert.equal(at('Hotel Example', 'Old Quarter'), 'Hotel Example, Old Quarter')
  assert.equal(at('Cafe', '12 Example St'), '1,2')
  // Neither is sure to find it: the exact spot if there is one, or else the area.
  for (const title of ['Dinner!', 'Sunset walk', 'Rest at the hotel']) {
    assert.equal(at(title, 'Old Quarter, Sampletown'), '1,2', title)
    assert.equal(at(title, 'Old Quarter, Sampletown', null), 'Old Quarter, Sampletown', title)
  }
  assert.equal(at('Sample Museum', null), '1,2')
  assert.equal(at('Sample Museum', null, null), '')
  assert.equal(at('S', '48, Example Street, Quarter, District 4e, City, Region, 75004, Nowhere'), '48 Example Street, 75004, Nowhere')
})
test('a custom name never reaches Google, and the address keeps the street', () => {
  // Saved before names could be changed: the street is only in the title.
  const old = stop('Rua Example', 1, 2, { address: '4000-001 Porto, Portugal' })
  assert.equal(placeText(old), 'Rua Example, 4000-001 Porto, Portugal')
  const address = fullAddress(old.title, old.address!)
  assert.equal(address, 'Rua Example, 4000-001 Porto, Portugal')
  assert.equal(fullAddress(old.title, address), address)
  for (const title of ['Dinner with friends', "Anna's birthday"])
    assert.equal(placeText({ ...old, title, place_name: 'Rua Example', address }), address)
  assert.equal(fullAddress('Sample Tavern', 'Sample Street 4, Sampletown'), 'Sample Street 4, Sampletown')
})
test('house numbers are told apart from postcodes and ordinals', () => {
  for (const a of ['12 Example St', 'Carrer Example 401, Sampletown', 'Carrer Example, 401', '5, Avenue Example', 'Cafe, 5b Example Rd', '1600 Example Parkway, Sampletown, USA', '350 5th Ave', 'Rua Example 12, 4000-001 Porto', '10-12 Example St, Sampletown']) assert.ok(hasHouseNumber(a), a)
  for (const a of ['75001 Paris, France', 'Rue Example, 75001 Paris', '4000-001 Porto, Portugal', 'Rua Example, 4000-001 Porto', '00-001 Warszawa', '111 22 Stockholm', '1010 Wien, Austria', '5th Avenue, New York', 'Rue Example, Paris 7e Arrondissement', 'Old Quarter, Sampletown', 'AAA airport']) assert.ok(!hasHouseNumber(a), a)
})
test('separators are escaped, and one stop with and without a position is not repeated', () => {
  const url = directionsUrl([stop('a', 1, 2), stop('b', null, null, { address: '1|2 Main St' }), stop('c', 3, 4)], 'bike')
  assert.ok(url.includes('waypoints=1%7C2+Main+St'))
  assert.equal(params(url).get('travelmode'), 'bicycling')
  const address = '1 Main St'
  assert.equal(routeStops([stop('a', 1, 2, { address }), stop('b', null, null, { address })]).length, 1)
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
  for (const link of ['https://example.com', 'see http://user:sample@example.com/a', 'www.example.com', 'example.com/a', 'example.com?code=1', 'example.com:8080/a', 'example.com/stay?code=A1', 'bit.ly/abc123', 'ftp://example.com/a']) assert.ok(looksLikeLink(link), link)
  for (const name of ['Sample Cafe', 'St. Mary / Old Town', 'Bar 24/7', 'Cafe No.5', 'No. 5/7 Main St.', 'What? Wine Bar', '41.5, 2.5', 'Hotel.com']) assert.ok(!looksLikeLink(name), name)
})

test('an address is looked up near the day, and a far match is refused', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json(photon))
  const on = new AbortController().signal
  assert.deepEqual(await findStop('4 Main St', { lat: 41, lng: 2 }, on), { lat: 41.5, lng: 2.5, rough: false })
  assert.equal(await findStop('4 Main St', { lat: 10, lng: 2 }, on), null)
  assert.deepEqual(await findStop('4 Main St', undefined, on), { lat: 41.5, lng: 2.5, rough: false })
})

test('a saved name or address that holds a web address is never looked up', async (t) => {
  const asked = t.mock.method(globalThis, 'fetch', async () => Response.json(photon))
  const on = new AbortController().signal
  for (const text of ['https://example.com/a?code=1, Sampletown', 'Sample Cafe, www.example.com/a']) {
    assert.equal(await findStop(text, undefined, on), null)
    assert.deepEqual(await searchPlaces(text, undefined, on), [])
  }
  assert.equal(asked.mock.callCount(), 0)
})

test('place searches keep a second apart, and a cancelled one is never sent', async (t) => {
  const at: number[] = []
  t.mock.method(globalThis, 'fetch', async () => { at.push(Date.now()); return Response.json(photon) })
  const on = new AbortController().signal, off = new AbortController()
  const cancelled = assert.rejects(searchPlaces('gap 0', undefined, off.signal))
  off.abort()
  await Promise.all([cancelled, searchPlaces('gap 1', undefined, on), searchPlaces('gap 2', undefined, on)])
  assert.equal(at.length, 2)
  assert.ok(at[1]! - at[0]! >= 1000)
})

test('a travel time is guessed from the distance, and only with both places known', () => {
  const airport = { title: 'BCN', address: null, lat: 41.2971, lng: 2.0785 }, center = { title: 'Center', address: null, lat: 41.39, lng: 2.165 }
  assert.equal(travelMinutes(airport, center, 'taxi'), 25)
  assert.ok(travelMinutes(airport, center, 'transit')! > 25)
  assert.equal(travelMinutes(center, center, 'taxi'), 5)
  assert.equal(travelMinutes(airport, { title: 'Hotel', address: 'Street 1' }, 'taxi'), null)
})

const at = (name: string, lat: number, lng: number) => ({ geometry: { coordinates: [lng, lat] }, properties: { name } })
// Answers each service from a list of [what the address must include, what comes back].
const services = (t: { mock: typeof import('node:test').mock }, answers: [string, unknown][]) => {
  const asked: URL[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    asked.push(new URL(url))
    return Response.json(answers.find(([part]) => decodeURIComponent(url.replace(/\+/g, ' ')).includes(part))?.[1] ?? (url.includes('photon') ? { features: [] } : []))
  })
  return asked
}
const names = async (q: string, near: Parameters<typeof searchPlaces>[1]) => (await searchPlaces(q, near, new AbortController().signal)).map((p) => p.title)

test('nearby places come first, the rest stay, and one good answer is one request', async (t) => {
  const asked = services(t, [['photon', { features: [at('Far', 10, 10), at('Close', 41.1, 2.1), at('Close', 41.1, 2.1)] }]])
  assert.deepEqual(await names('order', { lat: 41.0712345, lng: 2.0312345 }), ['Close', 'Far'])
  assert.equal(asked.length, 1)
  // Only a rough area is sent.
  assert.deepEqual([asked[0]!.searchParams.get('lat'), asked[0]!.searchParams.get('lon')], ['41.1', '2'])
})
test('nothing nearby: the second service is asked for this area only, then the name without its kind', async (t) => {
  const asked = services(t, [['q=Sample market', { features: [at('Sample market inn', 10, 10)] }], ['photon.komoot.io/api/?q=Sample&', { features: [at('Mercat Sample', 41, 2)] }]])
  assert.deepEqual(await names('Sample market', { lat: 41, lng: 2 }), ['Mercat Sample', 'Sample market inn'])
  assert.deepEqual(asked.map((u) => u.hostname), ['photon.komoot.io', 'nominatim.openstreetmap.org', 'photon.komoot.io'])
  assert.equal(asked[1]!.searchParams.get('bounded'), '1')
  assert.equal(asked[2]!.searchParams.get('osm_tag'), ':marketplace')
})
test('a name many far places share does not stop the search for the one nearby', async (t) => {
  services(t, [['osm_tag', { features: [at('Mercat Sample', 41, 2)] }], ['photon', { features: [at('Sample Market', 10, 10), at('Sample Market', 20, 20)] }]])
  assert.equal((await names('sample market', { lat: 41, lng: 2 }))[0], 'Mercat Sample')
})
test('a far landmark typed by its full name stays the answer', async (t) => {
  const asked = services(t, [['photon', { features: [at('Sample Tower', 10, 10)] }]])
  assert.deepEqual(await names('sample tower', { lat: 41, lng: 2 }), ['Sample Tower'])
  assert.equal(asked.length, 2)
})
test('a saved address is never loosened into another place', async (t) => {
  const asked = services(t, [])
  assert.equal(await findStop('4 Park Rd, Sampletown', { lat: 41, lng: 2 }, new AbortController().signal), null)
  assert.deepEqual([...new Set(asked.map((u) => u.searchParams.get('q')))], ['4 Park Rd, Sampletown', 'Park Rd, Sampletown'])
})
test('an unknown house number falls back to its street, marked as rough, and a wrong guess is refused', async (t) => {
  const on = new AbortController().signal
  const street = { geometry: { coordinates: [2, 41] }, properties: { name: 'Example Road', city: 'Sampletown' } }
  services(t, [['q=Example Road, Sampletown', { features: [street] }], ['q=7 Other Lane', { features: [at('Sampletown', 41, 2)] }]])
  assert.deepEqual(await findStop('99 Example Road, Sampletown', { lat: 41, lng: 2 }, on), { lat: 41, lng: 2, rough: true })
  assert.equal((await findStop('9999 Example Road, Sampletown', { lat: 41, lng: 2 }, on))?.rough, true)
  assert.equal(await findStop('7 Other Lane, Sampletown', { lat: 41, lng: 2 }, on), null)
})
test('a typed address gets the city, unless it already names a place', () => {
  assert.equal(typedAddress('12 Example St', 'Sampletown'), '12 Example St, Sampletown')
  for (const full of ['12 Example St, Elsewhere', 'Cafe in sampletown']) assert.equal(typedAddress(full, 'Sampletown'), full)
  assert.equal(typedAddress('12 Example St', undefined), '12 Example St')
})
test('a city known by name is placed once, and a web address in it is never sent', async (t) => {
  const asked = services(t, [['q=Sampletown', [{ lat: '41', lon: '2', name: 'Sampletown', display_name: 'Sampletown' }]], ['photon', { features: [at('Far', 10, 10), at('Close', 41, 2)] }]])
  assert.deepEqual(await names('by city', { city: 'Sampletown' }), ['Close', 'Far'])
  assert.deepEqual(await names('by city again', { city: 'Sampletown' }), ['Close', 'Far'])
  assert.equal(asked.filter((u) => u.searchParams.get('q') === 'Sampletown').length, 1)
  await names('by link', { city: 'example.com/stay?code=1' })
  assert.ok(!asked.some((u) => u.href.includes('example.com')))
})
test('where to look first: that day, then its city, then anywhere in the trip', () => {
  const items = [['2030-06-01', 1], ['2030-06-05', 5]].map(([day, lat]) => ({ day, lat, lng: 0 })) as Parameters<typeof nearOn>[1]
  const cities = [['One', '2030-06-01', '2030-06-03'], ['Two', '2030-06-07', '2030-06-09']].map(([name, arrive_on, leave_on]) => ({ id: name, name, arrive_on, leave_on, position: 0 })) as Parameters<typeof nearOn>[2]
  assert.deepEqual(nearOn('2030-06-05', items, cities), { lat: 5, lng: 0 })
  assert.deepEqual(nearOn('2030-06-02', items, cities), { lat: 1, lng: 0 })
  assert.deepEqual(nearOn('2030-06-08', items, cities), { city: 'Two' })
  assert.deepEqual(nearOn('', items, cities), { lat: 1, lng: 0 })
  assert.equal(nearOn('2030-06-08', [], []), undefined)
})
