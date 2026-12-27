import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Flight, Item, OptionGroup } from '../src/supabase.ts'
import { findGaps } from '../src/trip/gaps.ts'
import { buildSchedule, curb, layovers, nowAndNext, ridePlace, rideStart, rideUrl } from '../src/trip/schedule.ts'
import { daysBetween } from '../src/time.ts'

const item = (id: string, over: Partial<Item> = {}): Item => ({
  id, city_id: null, option_group_id: null, kind: 'activity', status: 'idea', title: id, notes: null, address: null, url: null, day: '2030-06-02', plan: 'A',
  optional: false, start_time: null, end_time: null, reserved_time: null, position: 0, updated_at: '', cost_per_person: null, currency: null, cost_estimated: false,
  travel_mode: null, travel_minutes: null, travel_note: null, ...over,
})
const flight = (id: string, from: [string, string, string], to: [string, string, string]): Flight => ({
  item_id: id, trip_id: 't', flight_number: 'XX 1', from_airport: from[0], from_time_zone: from[1], departs_at: from[2], to_airport: to[0], to_time_zone: to[1], arrives_at: to[2],
  from_terminal: null, to_terminal: null, live_status: null, status_checked_at: null, expected_departs_at: null, expected_arrives_at: null,
})
const NY = 'America/New_York'
const PT = 'Europe/Lisbon'
const ES = 'Europe/Madrid'
// Leaves 6 PM on the 1st in New York, lands 6 AM on the 2nd in Lisbon.
const out = flight('out', ['JFK', NY, '2030-06-01T22:00:00Z'], ['LIS', PT, '2030-06-02T05:00:00Z'])
const outItem = item('out', { kind: 'flight', day: '2030-06-01', start_time: '18:00:00' })
const hotel = item('hotel', { kind: 'lodging', start_time: '15:00:00', end_day: '2030-06-04', end_time: '11:00:00', address: 'Rua 1' })
const days = daysBetween('2030-06-01', '2030-06-04')
const line = (s: ReturnType<typeof buildSchedule>) => s.map((d) => `${d.day.slice(8)}: ${d.entries.map((e) => e.key).join(' ')}`.trim())

test('flights, landings, stays and check-outs fall in time order', () => {
  const items = [item('dinner', { start_time: '20:00:00' }), hotel, outItem, item('last', { day: '2030-06-04', start_time: '09:00:00' })]
  const s = buildSchedule({ days, items, flights: [out] })
  assert.deepEqual(line(s), ['01: out', '02: out-land hotel dinner', '03:', '04: last hotel-out'])
  assert.deepEqual(s.map((d) => d.stay?.id), [undefined, 'hotel', 'hotel', undefined])
  assert.equal(s[3]!.woke?.id, 'hotel')
})

test('unpicked rides show only to people who can edit, before departure and after landing', () => {
  const s = buildSchedule({ days, items: [outItem], flights: [out], canEdit: true })
  assert.deepEqual(line(s).slice(0, 2), ['01: out-to_airport out', '02: out-land out-from_airport'])
  assert.deepEqual(curb(out, 'to_airport'), { day: '2030-06-01', time: '15:00', at: 900 })
  assert.equal(curb(out, 'from_airport').time, '07:00')
})

test('a ride leaves early enough, even the day before', () => {
  assert.equal(rideStart(out, 'to_airport', 50).time, '14:10')
  const dawn = flight('dawn', ['LIS', PT, '2030-06-03T01:00:00Z'], ['JFK', NY, '2030-06-03T09:00:00Z'])
  assert.deepEqual(rideStart(dawn, 'to_airport', 30), { day: '2030-06-02', time: '22:30', at: 1350 })
})

test('a flight outside the trip dates gets its own day', () => {
  assert.equal(buildSchedule({ days: days.slice(1), items: [outItem], flights: [out] })[0]!.day, '2030-06-01')
})

test('a connection is a layover, with no rides into the city', () => {
  const on = flight('on', ['LIS', PT, '2030-06-02T06:20:00Z'], ['MAD', ES, '2030-06-02T07:40:00Z'])
  assert.equal(layovers([on, out])[0]!.minutes, 80)
  const s = buildSchedule({ days, items: [outItem, item('on', { kind: 'flight', start_time: '07:20:00' })], flights: [out, on], canEdit: true })
  assert.deepEqual(line(s)[1], '02: out-land out-layover on on-from_airport')
})

test('now and next use the clock of the place you are in', () => {
  const items = [outItem, item('breakfast', { start_time: '09:00:00', end_time: '10:00:00' }), item('tram', { start_time: '11:00:00' }), item('tapas', { day: '2030-06-03', start_time: '20:00:00' })]
  const s = buildSchedule({ days, items, flights: [out], cities: [{ time_zone: ES, arrive_on: '2030-06-03' }] })
  const at = (iso: string) => nowAndNext(s, Date.parse(iso))
  assert.deepEqual(at('2030-05-20T00:00:00Z'), { now: undefined, next: undefined })
  assert.deepEqual(at('2030-06-01T12:00:00Z'), { now: undefined, next: 'out' })
  assert.deepEqual(at('2030-06-02T00:00:00Z'), { now: 'out', next: 'out-land' })
  assert.deepEqual(at('2030-06-02T08:30:00Z'), { now: 'breakfast', next: 'tram' }) // 9:30 in Lisbon
  assert.deepEqual(at('2030-06-02T09:30:00Z'), { now: undefined, next: 'tram' })
  assert.deepEqual(at('2030-06-03T18:05:00Z'), { now: 'tapas', next: undefined }) // 8:05 PM in Madrid
})

const gaps = (items: Item[], flights: Flight[] = [], groups: OptionGroup[] = []) =>
  findGaps({ days: buildSchedule({ days, items, flights, groups, canEdit: true }), tripDays: days, items, flights, groups })
const ids = (h: ReturnType<typeof gaps>) => h.map((x) => x.id)

test('reminds about online check-in and bags on arrival, until they are planned', () => {
  assert.deepEqual(ids(gaps([outItem, hotel], [out])), ['checkin:out', 'bags-in:hotel'])
  assert.equal(gaps([outItem, hotel], [out])[0]!.add!.day, '2030-05-31')
  assert.deepEqual(ids(gaps([outItem, hotel, item('Drop bags', { start_time: '08:00:00' }), item('Online check-in', { day: '2030-06-01' })], [out])), [])
})

test('reminds about nights without a stay and stays without a check-out', () => {
  assert.deepEqual(ids(gaps([hotel])), ['night:2030-06-01:1'])
  assert.deepEqual(ids(gaps([{ ...hotel, end_day: null }])), ['checkout:hotel'])
  assert.deepEqual(ids(gaps([{ ...hotel, day: '2030-06-01', end_day: '2030-06-02' }])), ['night:2030-06-02:2'])
  assert.deepEqual(gaps([item('walk')]), [])
})

test('reminds about bags after check-out and about moving between stays', () => {
  const first = { ...hotel, day: '2030-06-01', end_day: '2030-06-02' }
  const second = item('second', { kind: 'lodging', day: '2030-06-02', start_time: '16:00:00', end_day: '2030-06-04', address: 'Calle 2' })
  const museum = item('museum', { start_time: '14:00:00' })
  assert.deepEqual(ids(gaps([first, second, museum])), ['bags-out:hotel', 'move:hotel:second'])
  assert.deepEqual(ids(gaps([first, second, item('train', { kind: 'transport', start_time: '12:00:00' })])), [])
})

test('reminds about missing or tight travel between stops', () => {
  const a = item('a', { start_time: '10:00:00', end_time: '11:00:00', lat: 38.71, lng: -9.14 })
  const b = item('b', { start_time: '11:10:00', lat: 38.72, lng: -9.14 })
  const [walk] = gaps([a, b])
  assert.equal(walk!.change!.to.travel_mode, 'walk')
  assert.match(gaps([a, { ...b, travel_mode: 'walk', travel_minutes: 25 }])[0]!.detail, /25 min and you have 10 min/)
  assert.deepEqual(gaps([a, { ...b, travel_mode: 'walk', travel_minutes: 5 }]), [])
  assert.deepEqual(gaps([a, { ...b, start_time: '12:00:00' }]), []) // the estimate fits
  assert.deepEqual(ids(gaps([a, { ...b, start_time: '12:00:00', lat: 38.9 }])), ['travel:a:b'])
})

test('a picked ride that no longer fits the flight is pointed out', () => {
  const group: OptionGroup = { id: 'g', title: '', day: null, start_time: null, chosen_item_id: 'ride', flight_item_id: 'out', leg: 'to_airport', buffer_minutes: 120 }
  const ride = item('ride', { kind: 'transport', day: '2030-06-01', start_time: '15:20:00', option_group_id: 'g', travel_mode: 'taxi', travel_minutes: 40 })
  assert.deepEqual(ids(gaps([outItem, ride], [out], [group])), ['checkin:out'])
  const late = { ...out, departs_at: '2030-06-01T23:00:00Z' }
  assert.deepEqual(gaps([outItem, ride], [late], [group]).at(-1)!.change!.to, { day: '2030-06-01', start_time: '16:20' })
})

test('a ride goes to that day\'s stay, or the place picked instead, and maps never get just a name', () => {
  const items = [hotel, outItem]
  assert.equal(ridePlace(items, out, 'from_airport')?.stay?.id, 'hotel')
  const url = new URL(rideUrl(out, 'from_airport', ridePlace(items, out, 'from_airport'), 'transit')!)
  assert.deepEqual(['origin', 'destination', 'travelmode'].map((k) => url.searchParams.get(k)), ['LIS airport', 'Rua 1', 'transit'])
  const group = { place_title: 'Museum', place_address: 'Rua 2', place_lat: 38.7, place_lng: -9.1, leg: 'from_airport' } as OptionGroup
  const picked = new URL(rideUrl(out, 'from_airport', ridePlace(items, out, 'from_airport', group), 'taxi')!)
  assert.equal(picked.searchParams.get('destination'), '38.7,-9.1')
  assert.equal(rideUrl(out, 'from_airport', ridePlace([{ ...hotel, address: null }], out, 'from_airport'), 'taxi'), null)
  // The day a flight leaves, the ride starts where you slept the night before.
  const home = flight('home', ['LIS', PT, '2030-06-04T16:00:00Z'], ['JFK', NY, '2030-06-05T00:00:00Z'])
  assert.equal(ridePlace(items, home, 'to_airport')?.title, 'hotel')
  assert.equal(new URL(rideUrl(home, 'to_airport', ridePlace(items, home, 'to_airport'), 'drive')!).searchParams.get('origin'), 'Rua 1')
})
