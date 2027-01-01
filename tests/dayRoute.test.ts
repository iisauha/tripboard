// The whole day's route, from the itinerary to the link. Made-up places only.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Flight, Item, OptionGroup } from '../src/supabase.ts'
import { airportCities } from '../src/airports.ts'
import { airportSpots } from '../src/maps/airportSpots.ts'
import { dayRoute, type Ends } from '../src/maps/dayRoute.ts'
import { buildSchedule } from '../src/trip/schedule.ts'
import { waysOn } from '../src/trip/ways.ts'

const D = '2030-06-04'
const item = (id: string, time: string | null, lat: number | null, over: Partial<Item> = {}) => ({
  id, title: id, kind: 'activity', plan: 'A', day: D, start_time: time, end_time: null, position: 0, option_group_id: null,
  address: null, lat, lng: lat === null ? null : 2, travel_mode: null, travel_minutes: null, status: 'idea', ...over,
}) as Item
const flight = (id: string, over: Partial<Flight> = {}) => ({
  item_id: id, flight_number: 'XX1', from_airport: 'AAA', to_airport: 'BBB', from_time_zone: 'UTC', to_time_zone: 'UTC',
  departs_at: `${D}T12:00:00Z`, arrives_at: `${D}T14:00:00Z`, ...over,
}) as Flight
const route = (items: Item[], flights: Flight[] = [], groups: OptionGroup[] = [], day = D, ends?: Ends) =>
  dayRoute(buildSchedule({ days: ['2030-06-03', D, '2030-06-05'], items, flights, groups }).find((d) => d.day === day)!, ends)
const names = (r: ReturnType<typeof route>) => r.stops.map((s) => s.title)
const mode = (url: string | undefined) => new URL(url!).searchParams.get('travelmode')
const hotel = item('Hotel', '15:00', 1, { kind: 'lodging', day: '2030-06-03', end_day: '2030-06-05' })

test('stops at the stay to drop bags, and again to check in', () => {
  const stay = { ...hotel, day: D, bags_time: '08:00' }
  assert.deepEqual(names(route([stay, item('A', '09:00', 1.01)])), ['Hotel', 'A', 'Hotel'])
})

test('landing, dropping bags and checking in are three stops, and Google gets the hotel once', () => {
  const f = item('Fly', '22:00', null, { kind: 'flight', day: '2030-06-03' })
  const over = flight('Fly', { departs_at: '2030-06-03T22:00:00Z', arrives_at: `${D}T07:00:00Z` })
  const stay = item('Hotel', '15:00', null, { kind: 'lodging', day: D, end_day: '2030-06-05', bags_time: '09:45', address: '12 Sample St, Sampletown' })
  const group = { id: 'g', flight_item_id: 'Fly', leg: 'from_airport', chosen_item_id: 'Ride', buffer_minutes: null } as unknown as OptionGroup
  const ride = item('Ride', '08:00', null, { kind: 'transport', option_group_id: 'g', travel_mode: 'taxi' })
  const labels = (r: ReturnType<typeof route>) => r.stops.map((s) => s.label ?? s.title)
  const r = route([f, ride, stay], [over], [group])
  assert.deepEqual(labels(r), ['BBB airport', 'Drop bags at Hotel', 'Check in at Hotel'])
  const url = new URL(r.whole!).searchParams
  assert.deepEqual([url.get('origin'), url.get('waypoints'), url.get('destination')], ['BBB airport', null, '12 Sample St, Sampletown'])
  assert.deepEqual(r.parts(5).map((p) => [p.from, p.to]), [[1, 3]])
  // With something in between, Google goes back to the hotel.
  const far = route([f, ride, stay, item('Museum', '11:00', null, { address: '3 Other St, Sampletown' })], [over], [group])
  assert.deepEqual(labels(far), ['BBB airport', 'Drop bags at Hotel', 'Museum', 'Check in at Hotel'])
  assert.equal(new URL(far.whole!).searchParams.get('waypoints'), '12 Sample St, Sampletown|3 Other St, Sampletown')
  // Without a bag drop, the ride there and checking in stay one stop.
  assert.deepEqual(labels(route([f, ride, { ...stay, bags_time: null }], [over], [group])), ['BBB airport', 'Check in at Hotel'])
  // Walking back and checking in are one stop too.
  const back = item('Walk back to Hotel', '14:50', null, { kind: 'transport', travel_mode: 'walk', address: stay.address })
  assert.equal(route([f, ride, stay, item('Museum', '11:00', null, { address: '3 Other St, Sampletown' }), back], [over], [group]).stops.length, 4)
})
test('parts of a long day keep the numbers when one stop is counted twice', () => {
  const stay = { ...hotel, day: D, start_time: '08:30', bags_time: '08:00' }
  const r = route([stay, ...Array.from({ length: 6 }, (_, i) => item(`S${i}`, `${10 + i}:00`, 1.01 + i / 100))])
  assert.equal(r.stops.length, 8)
  assert.deepEqual(r.parts(5).map((p) => [p.from, p.to]), [[1, 6], [6, 8]])
})

test('starts where you slept and follows the order, a new time, and a removal', () => {
  const [a, b, c] = [item('A', '09:00', 1.01), item('B', '10:00', 1.02), item('C', '11:00', 1.03)]
  assert.deepEqual(names(route([hotel, a, b, c])), ['Hotel', 'A', 'B', 'C'])
  assert.deepEqual(names(route([hotel, a, { ...b, start_time: '12:00' }, c])), ['Hotel', 'A', 'C', 'B'])
  assert.deepEqual(names(route([hotel, a, c])), ['Hotel', 'A', 'C'])
})
test('swapping a backup in changes the route, and waiting plans stay out', () => {
  const [a, b, spare] = [item('A', '09:00', 1.01), item('B', '10:00', 1.02), item('Spare', '10:00', 1.05)]
  assert.deepEqual(names(route([a, b, { ...spare, day: null }, item('Rain', '10:00', 1.3, { plan: 'B' })])), ['A', 'B'])
  assert.deepEqual(names(route([a, { ...b, day: null }, spare])), ['A', 'Spare'])
})
test('a travel row and the event it leads to are one stop, and going back is its own', () => {
  const r = route([hotel, item('Walk to A', '08:50', 1.01, { kind: 'transport', travel_mode: 'walk' }), item('A', '09:00', 1.01),
    item('Walk back to Hotel', '12:00', 1, { kind: 'transport', travel_mode: 'walk' })])
  assert.deepEqual(names(r), ['Hotel', 'Walk to A', 'Walk back to Hotel'])
  assert.equal(mode(r.whole), 'walking')
})
test('an event without a place is named, a note is not', () => {
  const r = route([item('A', '09:00', 1.01), item('Lunch', '10:00', null), item('Rest', '10:30', null, { kind: 'note' }), item('B', '11:00', 1.02)])
  assert.deepEqual(r.missing, ['Lunch'])
  assert.deepEqual(names(r), ['A', 'B'])
})
test('a mixed or far day opens by car, one transit trip stays transit', () => {
  const a = item('A', '09:00', 1.01)
  assert.equal(mode(route([a, item('B', '10:00', 1.02, { travel_mode: 'transit' }), item('C', '11:00', 1.03, { travel_mode: 'walk' })]).whole), 'driving')
  assert.equal(mode(route([a, item('B', '10:00', 1.5)]).whole), 'driving')
  assert.equal(mode(route([a, item('B', '10:00', 1.5, { travel_mode: 'train' })]).whole), 'transit')
})
test('a long day keeps every stop: one link in the app, joined parts in a browser', () => {
  const r = route(Array.from({ length: 11 }, (_, i) => item(`S${i}`, `${8 + i}:00`.padStart(5, '0'), 1 + i / 100)))
  assert.equal(new URL(r.whole!).searchParams.get('waypoints')!.split('|').length, 9)
  const parts = r.parts(5)
  assert.deepEqual(parts.map((p) => [p.from, p.to]), [[1, 5], [5, 9], [9, 11]])
  assert.equal(route(Array.from({ length: 12 }, (_, i) => item(`S${i}`, `${8 + i}:00`.padStart(5, '0'), 1 + i / 100))).whole, undefined)
})
test('a flight splits the day at its two airports, and nothing drives across', () => {
  const f = item('Fly', '12:00', null, { kind: 'flight' })
  const r = route([hotel, item('A', '09:00', 1.01), f, item('B', '16:00', 9)], [flight('Fly')])
  assert.deepEqual(names(r), ['Hotel', 'A', 'AAA airport', 'BBB airport', 'B'])
  assert.deepEqual(r.parts(11).map((p) => [p.from, p.to]), [[1, 3], [4, 5]])
  assert.equal(r.whole, undefined)
})
test('landing the next morning starts that day at the airport, not where you slept', () => {
  const f = item('Fly', '22:00', null, { kind: 'flight', day: '2030-06-03' })
  const over = flight('Fly', { departs_at: '2030-06-03T22:00:00Z', arrives_at: `${D}T07:00:00Z` })
  assert.deepEqual(names(route([f, item('B', '10:00', 9)], [over])), ['BBB airport', 'B'])
})
test('a change of planes alone is no route', () => {
  const fs = [flight('F1'), flight('F2', { from_airport: 'BBB', to_airport: 'CCC', departs_at: `${D}T16:00:00Z`, arrives_at: `${D}T18:00:00Z` })]
  assert.equal(route([item('F1', '12:00', null, { kind: 'flight' }), item('F2', '16:00', null, { kind: 'flight' })], fs).parts(11).length, 0)
})
test('an airport ride goes to the picked place', () => {
  const f = item('Fly', '12:00', null, { kind: 'flight' })
  const group = { id: 'g', flight_item_id: 'Fly', leg: 'from_airport', chosen_item_id: 'Ride', place_title: 'Flat', place_address: '1 Sample St', buffer_minutes: null } as unknown as OptionGroup
  const r = route([f, item('Ride', '15:00', null, { kind: 'transport', option_group_id: 'g', travel_mode: 'taxi' })], [flight('Fly')], [group])
  assert.deepEqual(names(r), ['BBB airport', 'Flat'])
  assert.equal(mode(r.whole), 'driving')
})

test('every airport the app knows has a spot for its number on the map', () => {
  assert.equal(Object.keys(airportSpots).length, airportCities.length)
})

const inside = (id: string, lat: number | null, over = {}) => ({ id, item_id: 'x', title: id, address: null, lat, lng: lat === null ? null : 2, position: 0, ...over })
test('places inside an event are stops, in place of an area but after a real address', () => {
  const area = item('Old quarter', '10:00', 1.5, { address: 'Old quarter, Sampletown', places: [inside('Tile house', 1.02), inside('Just an idea', null), inside('Wave house', 1.03)] })
  const [a, c] = [item('A', '09:00', 1.01), item('C', '12:00', 1.04)]
  assert.deepEqual(names(route([a, area, c])), ['A', 'Tile house', 'Wave house', 'C'])
  assert.deepEqual(names(route([a, { ...area, address: '12 Sample St, Sampletown' }, c])), ['A', 'Old quarter', 'Tile house', 'Wave house', 'C'])
  // Without a place that can be found, the event itself stays.
  assert.deepEqual(names(route([a, { ...area, places: [inside('Just an idea', null)] }, c])), ['A', 'Old quarter', 'C'])
  // And an event with no place of its own is no longer missing.
  assert.deepEqual(route([a, { ...area, address: null, lat: null, lng: null }, c]).missing, [])
})
test('travel lines go to the first place inside and leave from the last', () => {
  const area = item('Old quarter', '10:00', 1.5, { places: [inside('Tile house', 1.02), inside('Wave house', 1.03)] })
  const d = buildSchedule({ days: [D], items: [item('A', '09:00', 1.01), area, item('C', '12:00', 1.04)], flights: [] })[0]!
  const ends = (key: string) => { const q = new URL(waysOn(d).get(key)!.url!).searchParams; return [q.get('origin'), q.get('destination')] }
  assert.deepEqual(ends('Old quarter'), ['1.01,2', '1.02,2'])
  assert.deepEqual(ends('C'), ['1.03,2', '1.04,2'])
})

test('a picked start and end cut the hotel and airport off, and follow the day', () => {
  const day = [hotel, item('A', '09:00', 1.01), item('Lost', '09:30', null), item('B', '10:00', 1.02), item('C', '11:00', 1.03), item('Lost too', '12:00', null)]
  const f = item('Fly', '20:00', null, { kind: 'flight' })
  const cut = (items: Item[], start: string | null, end: string | null) => route([...items, f], [flight('Fly', { departs_at: `${D}T20:00:00Z`, arrives_at: `${D}T22:00:00Z` })], [], D, { start, end })
  assert.deepEqual(names(cut(day, 'A', 'C')), ['A', 'B', 'C'])
  assert.deepEqual(cut(day, 'A', 'C').missing, ['Lost'])
  assert.deepEqual(cut(day, null, 'B').stops.map((s) => s.title), ['Hotel', 'A', 'B'])
  // A new event in between joins in. Ends that swapped places keep what is between them.
  assert.deepEqual(names(cut([...day, item('New', '10:30', 1.5)], 'A', 'C')), ['A', 'B', 'New', 'C'])
  assert.deepEqual(names(cut(day, 'C', 'A')), ['A', 'B', 'C'])
  // An end that was deleted falls back to the day's own.
  const gone = cut(day, 'deleted', 'B')
  assert.deepEqual([gone.from, names(gone)], [0, ['Hotel', 'A', 'B']])
  // Only the flight itself is between its two airports.
  assert.deepEqual(cut(day, 'Fly-from', 'Fly-to').parts(5), [])
})
