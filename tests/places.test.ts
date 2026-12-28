import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cityOn, citiesOn, coverCity, inOrder, nextDates, splitNames, type City } from '../src/places/cities.ts'
import { countriesIn, guessZone } from '../src/places/zones.ts'
import { placeMatch, score, small, toPhoto, type FilePage } from '../src/places/photos.ts'

const city = (name: string, arrive_on: string | null, leave_on: string | null, position = 0, photo_url: string | null = null): City =>
  ({ id: name, trip_id: 't', name, arrive_on, leave_on, position, photo_url, time_zone: null })
const trip = [city('Later', null, null, 1), city('Kyoto', '2030-04-05', '2030-04-08', 2, 'k'), city('Tokyo', '2030-04-01', '2030-04-05', 3, 't')]

test('places follow their dates, and undated ones go last', () => {
  assert.deepEqual(inOrder(trip).map((c) => c.name), ['Tokyo', 'Kyoto', 'Later'])
})
test('a travel day belongs to the place you reach', () => {
  assert.deepEqual(citiesOn(trip, '2030-04-05').map((c) => c.name), ['Tokyo', 'Kyoto'])
  assert.equal(cityOn(trip, '2030-04-05')?.name, 'Kyoto')
  assert.equal(cityOn(trip, '2030-04-09'), undefined)
})
test('the cover follows the day, then falls back to the first photo', () => {
  assert.equal(coverCity(trip, '2030-04-07')?.name, 'Kyoto')
  assert.equal(coverCity(trip, '2030-04-30')?.name, 'Tokyo')
  assert.equal(coverCity([trip[0]!], '2030-04-01')?.name, 'Later')
  assert.equal(coverCity([], '2030-04-01'), undefined)
})
test('a new place starts where the last one ends', () => {
  assert.deepEqual(nextDates(trip, '2030-04-01', '2030-04-10'), { arrive: '2030-04-08', leave: '2030-04-10' })
  assert.deepEqual(nextDates([], '2030-04-01', '2030-04-10'), { arrive: '2030-04-01', leave: '2030-04-10' })
})
test('several places typed in one box', () => {
  assert.deepEqual(splitNames(' Oslo, Bergen ,, Oslo\nVoss'), ['Oslo', 'Bergen', 'Voss'])
})

const file = (over: object = {}, meta: object = {}): FilePage => ({ imageinfo: [{
  thumburl: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/View.jpg/1280px-View.jpg?utm_source=x',
  descriptionurl: 'https://commons.wikimedia.org/wiki/File:View.jpg', width: 4000, height: 2600, mime: 'image/jpeg',
  extmetadata: { Artist: { value: 'Alex Example' }, LicenseShortName: { value: 'CC BY-SA 4.0' }, ...meta }, ...over }] })
const read = (f: FilePage) => toPhoto(f, (s) => s)

test('a photo keeps its credit and link', () => {
  const p = read(file())!
  assert.equal(p.credit, 'Alex Example, CC BY-SA 4.0')
  assert.equal(p.url, 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/View.jpg/1280px-View.jpg')
  assert.match(small(p.url), /\/500px-View\.jpg$/)
})
test('photos we could not credit, license or fit are skipped', () => {
  for (const f of [file({ width: 900, height: 600 }), file({ width: 2000, height: 3000 }), file({ mime: 'image/svg+xml' }),
    file({}, { Artist: undefined }), file({}, { LicenseShortName: { value: 'GFDL' } }), file({}, { LicenseShortName: { value: 'CC BY-NC 4.0' } }),
    file({}, { Restrictions: { value: 'personality' } }), file({ thumburl: 'https://example.com/1280px-x.jpg' }),
    file({ descriptionurl: 'javascript:alert(1)' }), {}]) assert.equal(read(f), null)
  assert.equal(read(file({}, { Artist: undefined, LicenseShortName: { value: 'CC0' } }))?.credit, 'CC0')
})
test('sights rank above wildlife, people and events', () => {
  const page = (title: string, Categories = ''): FilePage => ({ title, imageinfo: [{ extmetadata: { Categories: { value: Categories } } }] })
  assert.ok(score(page('File:Harbour.jpg', 'Cityscapes of Example|Skylines')) > score(page('File:Harbour.jpg')))
  assert.ok(score(page('File:Gyps fulvus - 01.jpg', 'Birds of Example')) < -2)
  assert.ok(score(page('File:Sea slug (Flabellina babai), Example.jpg')) < 0)
})
test('time zones are guessed only when sure', () => {
  assert.equal(guessZone('Barcelona'), 'Europe/Madrid')
  assert.equal(guessZone(' málaga '), 'Europe/Madrid')
  assert.equal(guessZone('Portugal'), 'Europe/Lisbon')
  assert.equal(guessZone('Helsinki'), 'Europe/Helsinki')
  assert.equal(guessZone('United States'), null)
  assert.equal(guessZone('Nowhere at all'), null)
})
test('a photo has to be of that very place', () => {
  const page = (...c: string[]): FilePage => ({ title: 'File:Night view.jpg', imageinfo: [{ extmetadata: { Categories: { value: c.join('|') } } }] })
  const porto = (...c: string[]) => placeMatch(page(...c), 'Porto', ['portugal'])
  assert.equal(porto('June 2025 in Porto', 'Views of Ribeira'), 'yes')
  assert.equal(porto('Porto (Portugal)'), 'yes')
  assert.equal(porto('Night in Porto Alegre', 'Night skylines in Brazil'), 'no')
  assert.equal(porto('Brazil photographs taken on 2016-05-18'), 'no')
  assert.equal(porto('Featured pictures of Porto Covo', 'Waves in Portugal'), 'maybe')
  assert.equal(porto('Bridges in Portugal'), 'yes')
  // The same whole name in another country.
  assert.equal(placeMatch(page('Streets in Valencia', 'Buildings in Venezuela'), 'Valencia', ['spain']), 'no')
  assert.equal(placeMatch(page('Streets in Valencia'), 'Valencia', []), 'yes')
  assert.equal(placeMatch(page('Castles in Portugal'), 'Portugal', ['portugal']), 'yes')
})
test('a time zone gives its country', () => {
  assert.deepEqual(countriesIn('Europe/Lisbon'), ['portugal'])
  assert.ok(countriesIn('America/New_York').includes('united states'))
})
