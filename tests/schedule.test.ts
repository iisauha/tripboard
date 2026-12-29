import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Flight, Item, OptionGroup } from '../src/supabase.ts'
import { before, findAlarms, type Alarm } from '../src/trip/alarm.ts'
import { findGaps } from '../src/trip/gaps.ts'
import { buildSchedule, curb, hasLeg, layovers, nowAndNext, ridePlace, rideStart, rideUrl, wayTo } from '../src/trip/schedule.ts'
import { detailOf, hasFile } from '../src/trip/details.ts'
import { aftersOn, fromHere, isBack, nextAfter, placeAfter, spotsOn, wayUrl } from '../src/trip/travel.ts'
import { clockRange, daysBetween } from '../src/time.ts'
import { setMinutes, wayMinutes, waysOn } from '../src/trip/ways.ts'

const item = (id: string, over: Partial<Item> = {}): Item => ({
  id, city_id: null, option_group_id: null, kind: 'activity', status: 'idea', title: id, notes: null, address: null, url: null, day: '2030-06-02', plan: 'A',
  start_time: null, end_time: null, reserved_time: null, position: 0, updated_at: '', cost_per_person: null, currency: null, cost_estimated: false,
  travel_mode: null, travel_minutes: null, travel_note: null, after_item_id: null, ...over,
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

test('dropping bags comes before check-in, and a way from there keeps its place', () => {
  const early = { ...hotel, bags_time: '10:00:00' }
  const museum = item('museum', { start_time: '11:00:00', address: 'Rua 2' })
  const day = (items: Item[]) => buildSchedule({ days, items, flights: [] }).find((d) => d.day === '2030-06-02')!
  const d = day([museum, early])
  assert.deepEqual(d.entries.map((e) => e.key), ['hotel-bags', 'museum', 'hotel'])
  assert.equal(wayTo(d, 'museum').from?.id, 'hotel')
  assert.equal(detailOf(d.entries[0]!), 'Rua 1')
  // A check-in without a time never lands before it.
  assert.deepEqual(day([museum, { ...early, start_time: null, position: 1 }]).entries.map((e) => e.key), ['hotel-bags', 'hotel', 'museum'])
  const bags = aftersOn(d)[0]!
  assert.deepEqual([bags.key, bags.id], ['hotel-bags', undefined])
  const way = item('way', { kind: 'transport', travel_mode: 'walk', position: placeAfter(d, bags.key) })
  assert.deepEqual(day([museum, early, way]).entries.map((e) => e.key), ['hotel-bags', 'way', 'museum', 'hotel'])
  assert.equal(isBack(d, spotsOn(d, 'museum').find((s) => s.item?.id === 'hotel')!, 'museum'), true)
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
  assert.deepEqual(gaps([outItem, hotel], [out])[1]!.change!.to, { bags_time: '07:45' })
  assert.deepEqual(ids(gaps([outItem, { ...hotel, bags_time: '07:45:00' }], [out])), ['checkin:out'])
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

test('reminds about tight travel between stops', () => {
  const a = item('a', { start_time: '10:00:00', end_time: '11:00:00', lat: 38.71, lng: -9.14 })
  const b = item('b', { start_time: '11:10:00', lat: 38.72, lng: -9.14 })
  const [walk] = gaps([a, b])
  assert.equal(walk!.change!.to.travel_mode, 'walk')
  assert.match(gaps([a, { ...b, travel_mode: 'walk', travel_minutes: 25 }])[0]!.detail, /25 min and you have 10 min/)
  assert.deepEqual(gaps([a, { ...b, travel_mode: 'walk', travel_minutes: 5 }]), [])
  assert.deepEqual(gaps([a, { ...b, start_time: '12:00:00' }]), []) // the estimate fits
  assert.deepEqual(gaps([a, { ...b, start_time: '12:00:00', lat: 38.9 }]), []) // nobody has to say how they get there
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

const walk = (id: string, after: string | null, over: Partial<Item> = {}) => item(id, { kind: 'transport', travel_mode: 'walk', title: `Walk back to ${id}`, after_item_id: after, ...over })

test('a walk stays behind the event it follows, or the backup that replaced it', () => {
  const lunch = item('lunch', { start_time: '12:00:00' })
  const show = item('show', { start_time: '20:00:00' })
  const keys = (items: Item[]) => line(buildSchedule({ days: ['2030-06-02'], items, flights: [] }))[0]
  assert.equal(keys([walk('w', 'lunch', { position: 5 }), show, lunch]), '02: lunch w show')
  assert.equal(keys([walk('w', 'lunch', { position: 5 }), show, { ...lunch, start_time: '21:00:00' }]), '02: show lunch w')
  assert.equal(keys([walk('w', 'lunch'), walk('w2', 'lunch'), show, lunch]), '02: lunch w w2 show')
  // Lunch was swapped for its backup, so it lost its day.
  assert.equal(keys([walk('w', 'lunch'), show, { ...lunch, day: null, option_group_id: 'g' }, item('spare', { start_time: '13:00:00', option_group_id: 'g' })]), '02: spare w show')
  // Lunch is gone or moved to another day: the walk keeps its own place.
  assert.equal(keys([walk('w', null, { position: 780 }), show]), '02: w show')
  assert.equal(keys([walk('w', 'lunch', { position: 780 }), show, { ...lunch, day: '2030-06-03' }]), '02: w show')
  assert.equal(keys([walk('w', 'lunch', { start_time: '22:00:00' }), show, lunch]), '02: lunch show w')
})

test('after a landing, a walk comes behind it', () => {
  const s = buildSchedule({ days, items: [outItem, walk('w', 'out'), hotel], flights: [out] })
  assert.deepEqual(line(s).slice(0, 2), ['01: out', '02: out-land w hotel'])
})

test('a walk goes where its place is now', () => {
  const museum = item('museum', { address: 'New street 2', lat: 2, lng: 2 })
  const [d] = buildSchedule({ days: ['2030-06-02'], items: [museum, walk('museum-walk', 'museum', { title: 'Walk back to museum', address: 'Old street 1', lat: 1, lng: 1 })], flights: [] })
  const shown = d!.entries.find((e) => e.key === 'museum-walk')
  assert.equal(shown?.type === 'item' && shown.item.address, 'New street 2')
})

test('the way saved on an event shows once', () => {
  const [d] = buildSchedule({ days: ['2030-06-02'], items: [item('a', { start_time: '09:00:00' }), item('b', { start_time: '10:00:00', travel_mode: 'walk' })], flights: [] })
  assert.deepEqual(d!.entries.map((_, n) => hasLeg(d!.entries, n)), [false, true])
  const [e] = buildSchedule({ days: ['2030-06-02'], items: [item('a', { start_time: '09:00:00' }), walk('w', 'a'), item('b', { start_time: '10:00:00', travel_mode: 'walk' })], flights: [] })
  assert.deepEqual(e!.entries.map((_, n) => hasLeg(e!.entries, n)), [false, false, false])
})

test('adding travel offers the stay, the events and the airport, and knows the way back', () => {
  const a = item('a', { start_time: '09:00:00' })
  const b = item('b', { start_time: '12:00:00' })
  const home = flight('home', ['LIS', PT, '2030-06-03T20:00:00Z'], ['JFK', NY, '2030-06-04T04:00:00Z'])
  const items = [hotel, a, b, item('home', { kind: 'flight', day: '2030-06-03' })].map((i) => (i === a || i === b ? { ...i, day: '2030-06-03' } : i))
  const d = buildSchedule({ days, items, flights: [home] }).find((x) => x.day === '2030-06-03')!
  assert.deepEqual(aftersOn(d).map((x) => x.id), ['a', 'b', 'home'])
  const spots = spotsOn(d, 'a')
  assert.deepEqual(spots.map((s) => [s.key, s.note]), [['hotel', 'your stay'], ['b', 'later today'], ['LIS', undefined]])
  assert.equal(isBack(d, spots[0]!, 'a'), true) // woke up there
  assert.equal(isBack(d, spots[1]!, 'a'), false)
  assert.equal(isBack(d, spotsOn(d, 'b').find((s) => s.key === 'a')!, 'b'), true)
  assert.equal(nextAfter(d, 'a')?.id, 'b')
  assert.equal(nextAfter(d, 'b'), undefined)
  const at = placeAfter(d, 'a')
  assert.ok(at > 540 && at < 720)
})

test('Google Maps gets a real start and end, or starts from where you are', () => {
  const [from, to] = [item('a', { lat: 1, lng: 2 }), item('b', { lat: 3, lng: 4 })]
  assert.match(wayUrl(from, to, 'walk')!, /origin=1%2C2&destination=3%2C4/)
  assert.doesNotMatch(wayUrl(item('no place'), to, 'walk')!, /origin/)
  assert.equal(wayUrl(from, item('no place'), 'walk'), null)
  // Google starts at the phone's own location when a link names no start.
  assert.deepEqual([...new URL(fromHere(to)!).searchParams], [['api', '1'], ['destination', '3,4']])
  assert.equal(new URL(fromHere(to, 'taxi')!).searchParams.get('travelmode'), 'driving')
  assert.equal(fromHere(item('no place')), null)
})

test('the line under a name says at most two short things', () => {
  const at = (i: Item, added = [] as Parameters<typeof detailOf>[1]) => detailOf({ type: 'item', item: i, key: i.id, day: '2030-06-02', at: 0 }, added)
  const castle = item('castle', { start_time: '11:00:00', end_time: '13:30:00', address: 'Castle gate, Lisbon' })
  assert.equal(at(castle), 'Castle gate')
  assert.equal(at({ ...castle, notes: '\n- Bring water\n- Wear shoes' }), 'Bring water')
  assert.equal(at(castle, [{ item_id: 'castle', kind: 'note', title: 'Cut…', body: 'Meet at the north gate\nAsk for Sam' }]), 'Meet at the north gate')
  assert.equal(at(item('Castle', { address: 'Castle, Street 1, Lisbon' })), 'Street 1')
  assert.equal(at(item('plain')), undefined)
  assert.equal(at({ ...hotel, day: '2030-06-02' }), '2 nights · Rua 1')
  assert.equal(at(item('w', { kind: 'transport', travel_mode: 'walk', address: 'Rua 1' })), undefined) // its name says where
  const s = buildSchedule({ days, items: [outItem], flights: [out], canEdit: true })
  assert.deepEqual(s.flatMap((d) => d.entries).map((e) => detailOf(e)), ['Be there by 3:00 PM', 'XX 1 · lands Sun 6:00 AM', 'XX 1', 'Out around 7:00 AM'])
  assert.equal(hasFile('castle', [{ item_id: 'castle', kind: 'link', title: 'x' }]), false)
})

const wake = (items: Item[], flights: Flight[] = [], groups: OptionGroup[] = [], alarms: Alarm[] = []) =>
  findAlarms({ days: buildSchedule({ days, items, flights, groups, canEdit: true }), tripDays: days, items, flights, groups, alarms }).map((h) => `${h.day.slice(8)} ${h.title}: ${h.detail}`)
test('an alarm the evening before a check-out or flight, for the first thing that morning', () => {
  assert.deepEqual(wake([hotel]), ['03 Set alarm for 10:00 AM: 1 h before you check out at 11:00 AM. Set it on your phone.'])
  assert.deepEqual(wake([hotel, item('Breakfast', { day: '2030-06-04', start_time: '08:03:00' })]), ['03 Set alarm for 7:00 AM: 1 h 3 min before Breakfast at 8:03 AM. Set it on your phone.'])
  assert.deepEqual(wake([hotel], [], [], [{ day: '2030-06-04', minutes_before: 90 }]), ['03 Set alarm for 9:30 AM: 1 h 30 min before you check out at 11:00 AM. Set it on your phone.'])
  // Nobody knows the time, or it is late enough to sleep in, or it is an ordinary day.
  assert.deepEqual(wake([{ ...hotel, end_time: null }]), [])
  assert.deepEqual(wake([{ ...hotel, end_time: '14:00:00' }]), [])
  assert.deepEqual(wake([item('Museum', { start_time: '09:00:00' })]), [])
  // An evening flight, and landing from it the next morning.
  assert.deepEqual(wake([outItem], [out]), [])
})
test('the alarm for a flight counts the ride to the airport', () => {
  // Leaves Lisbon at 8 AM on the 4th, so be there at 6.
  const back = flight('back', ['LIS', PT, '2030-06-04T07:00:00Z'], ['OPO', PT, '2030-06-04T08:00:00Z'])
  const backItem = item('back', { kind: 'flight', day: '2030-06-04', start_time: '08:00:00' })
  const inn = { ...hotel, end_time: null }
  assert.deepEqual(wake([inn, backItem], [back]), ['03 Set alarm for 5:00 AM: 1 h before you should be at LIS at 6:00 AM, not counting the way there. Set it on your phone.'])
  assert.deepEqual(wake([{ ...inn, lat: 38.71, lng: -9.14 }, backItem], [back]), ['03 Set alarm for 4:40 AM: 1 h before you leave for LIS around 5:40 AM, a guess from the distance. Set it on your phone.'])
  const group = { id: 'g', trip_id: 't', title: 'g', flight_item_id: 'back', leg: 'to_airport', chosen_item_id: 'taxi', buffer_minutes: 120 } as OptionGroup
  const taxi = item('taxi', { kind: 'transport', day: '2030-06-04', start_time: '05:30:00', travel_mode: 'taxi', travel_minutes: 30, option_group_id: 'g' })
  assert.deepEqual(wake([inn, backItem, taxi], [back], [group]), ['03 Set alarm for 4:30 AM: 1 h before you leave for LIS at 5:30 AM. Set it on your phone.'])
  // Before the first evening of the trip.
  const first = [flight('back', ['LIS', PT, '2030-06-01T07:00:00Z'], ['OPO', PT, '2030-06-01T08:00:00Z'])]
  assert.deepEqual(wake([{ ...backItem, day: '2030-06-01' }], first), ['01 Set alarm for 5:00 AM: 1 h before you should be at LIS at 6:00 AM, not counting the way there. Set it on your phone the night before.'])
})
test('a picked alarm time has to come before the first thing', () => {
  assert.equal(before(5 * 60 + 30, '04:00'), 90)
  assert.equal(before(3 * 60, '23:30'), 210)
  assert.equal(before(5 * 60 + 30, '06:00'), undefined)
})

test('travel between two places is guessed from the distance, and never where someone already said', () => {
  const at = (id: string, time: string, lng: number, over: Partial<Item> = {}) => item(id, { start_time: time, lat: 38.7, lng, ...over })
  const ways = (...items: Item[]) => [...waysOn(buildSchedule({ days, items, flights: [] })[1]!)].map(([key, w]) => [key, w.mode, w.minutes])
  const [cafe, tower] = [at('cafe', '09:00:00', -9.1), at('tower', '12:00:00', -9.2)]
  assert.deepEqual(ways(cafe, at('museum', '10:00:00', -9.11), tower), [['museum', 'walk', 15], ['tower', 'taxi', 20]])
  assert.deepEqual(ways(cafe, item('rest', { start_time: '10:00:00' }), tower), [], 'nobody said where you rest')
  assert.deepEqual(ways(cafe, at('next door', '10:00:00', -9.1005)), [])
  assert.deepEqual(ways(cafe, at('another city', '20:00:00', -3.7)), [])
  assert.deepEqual(ways(cafe, { ...tower, travel_mode: 'transit' }), [])
  const back = at('Walk to tower', '11:00:00', -9.2, { kind: 'transport', travel_mode: 'walk' })
  assert.deepEqual(ways(cafe, back, tower), [])
  assert.equal(wayMinutes({ ...tower, travel_mode: 'taxi' }, cafe), 20)
  assert.equal(wayMinutes({ ...tower, travel_mode: 'taxi', travel_minutes: 35 }, cafe), 35)
  // Landing leads on by itself for someone who can't add a ride.
  const s = buildSchedule({ days, items: [outItem, at('lunch', '12:00:00', -9.14)], flights: [out] })
  assert.deepEqual([...waysOn(s[1]!)].map(([key, w]) => [key, w.mode]), [['lunch', 'taxi']])
})

test('minutes someone set count only from the row they were set from', () => {
  const at = (id: string, time: string, lng: number, over: Partial<Item> = {}) => item(id, { start_time: time, lat: 38.7, lng, ...over })
  const line = (...items: Item[]) => [...waysOn(buildSchedule({ days, items, flights: [] })[1]!)].map(([key, w]) => [key, w.mode, w.minutes, w.typed])
  const cafe = at('cafe', '09:00:00', -9.1)
  const stay = at('stay', '15:00:00', -9.2, { kind: 'lodging', end_day: '2030-06-04', bags_time: '10:00:00', ways: { bags: { from: 'cafe', minutes: 12, mode: 'transit' } } })
  assert.deepEqual(line(cafe, stay), [['stay-bags', 'transit', 12, true]])
  // Something in between: the way of going stays, the minutes don't.
  assert.deepEqual(line(cafe, at('museum', '09:30:00', -9.11), stay).at(-1), ['stay-bags', 'transit', 35, false])
  const tower = at('tower', '12:00:00', -9.2, { travel_mode: 'taxi', ways: { event: { from: 'cafe', minutes: 7 } } })
  const day = (...items: Item[]) => buildSchedule({ days, items, flights: [] })[1]!
  assert.equal(setMinutes(day(cafe, tower), tower), 7)
  assert.equal(setMinutes(day(cafe, at('museum', '10:00:00', -9.11), tower), tower), null)
})

test('a time range leaves out AM and PM', () => assert.equal(clockRange('12:30:00', '13:30:00'), '12:30 - 1:30'))
