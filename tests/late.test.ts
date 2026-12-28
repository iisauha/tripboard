import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Flight, Item } from '../src/supabase.ts'
import { canRunLate, lateChanges, movedBy, runLate, undoTimes, type Plan } from '../src/trip/late.ts'
import { buildSchedule } from '../src/trip/schedule.ts'

const DAY = '2030-06-02'
const item = (id: string, start: string | null, end: string | null = null, over: Partial<Item> = {}): Item => ({
  id, city_id: null, option_group_id: null, kind: 'activity', status: 'idea', title: id, notes: null, address: null, url: null, day: DAY, plan: 'A',
  optional: false, start_time: start && `${start}:00`, end_time: end && `${end}:00`, reserved_time: null, position: 0, updated_at: `v-${id}`, cost_per_person: null, currency: null, cost_estimated: false,
  travel_mode: null, travel_minutes: null, travel_note: null, after_item_id: null, ...over,
})
type More = { locks?: Map<string, boolean>; tickets?: (id: string) => boolean; flights?: Flight[] }
const run = (items: Item[], id: string, start: string, end: string, { flights = [], ...more }: More = {}) =>
  runLate({ day: buildSchedule({ days: [DAY], items, flights }).find((d) => d.day === DAY)!, id, start, end, ...more })!
const seen = (p: Plan) => p.later.map((l) => [l.entry.item.id, l.now.slice(0, 5), l.keeps, l.late].filter((x) => x !== undefined && x !== false).join(' '))

const palace = item('palace', '12:00', '15:00')
const park = item('park', '15:30', '16:30')
const dinner = item('dinner', '18:00', '19:30', { kind: 'food' })
const bar = item('bar', '21:00')

test('staying an hour longer moves the next event, and dinner at 6 stays at 6', () => {
  const p = run([palace, park, dinner, bar], 'palace', '12:00', '16:00')
  assert.deepEqual(seen(p), ['park 16:30', 'dinner 18:00 true'])
  assert.deepEqual(p.changes.map((c) => c.to), [{ start_time: '16:30:00', end_time: '17:30:00', position: 0 }])
  assert.equal(p.event.end_time, '16:00:00')
  assert.equal(p.rest, true)
})

test('running into something that keeps its time is said, not hidden', () => {
  assert.deepEqual(seen(run([palace, park, dinner], 'palace', '12:00', '17:00')), ['park 17:30', 'dinner 18:00 true 30'])
  // Letting dinner go moves it, and everything after it.
  assert.deepEqual(seen(run([palace, park, dinner, bar], 'palace', '12:00', '17:00', { locks: new Map([['dinner', false]]) })), ['park 17:30', 'dinner 20:00', 'bar 23:00'])
  // The walk there counts, and an overlap that was planned all along is no news.
  assert.deepEqual(seen(run([palace, { ...dinner, travel_mode: 'walk', travel_minutes: 20 }], 'palace', '12:00', '17:45')), ['dinner 18:00 true 5'])
  assert.deepEqual(seen(run([palace, item('show', '14:00', null, { time_fixed: true })], 'palace', '12:00', '14:30')), ['show 14:00 true'])
  // Without an end, starting at the same time is already too late.
  assert.deepEqual(seen(run([palace, item('stroll', '17:00'), dinner], 'palace', '12:00', '16:00')), ['stroll 18:00', 'dinner 18:00 true 0'])
})

test('running early moves things forward, in whole five minutes', () => {
  assert.deepEqual(seen(run([palace, park, dinner], 'palace', '12:00', '14:00')), ['park 14:30', 'dinner 18:00 true'])
  assert.deepEqual(seen(run([palace, park], 'palace', '12:00', '15:07')), ['park 15:40'])
  assert.deepEqual(seen(run([palace, park], 'palace', '12:00', '14:07')), ['park 14:40'])
})

test('without a planned end, the next event only moves when it has to', () => {
  const open = item('open', '12:00')
  assert.deepEqual(seen(run([open, park], 'open', '12:00', '15:00')), ['park 15:30'])
  assert.deepEqual(seen(run([open, park], 'open', '12:00', '16:00')), ['park 16:00'])
  // A late start is known either way.
  assert.deepEqual(seen(run([open, park], 'open', '12:30', '')), ['park 16:00'])
})

test('reservations, tickets and what someone locked keep their time', () => {
  const keeps = (i: Item, more = {}) => run([palace, i], 'palace', '12:00', '15:30', more).later[0]!.keeps
  assert.equal(keeps(park), false)
  assert.equal(keeps({ ...park, reserved_time: '15:30:00' }), true)
  assert.equal(keeps({ ...park, status: 'booked' }), true)
  assert.equal(keeps(park, { tickets: () => true }), true)
  assert.equal(keeps({ ...park, time_fixed: true }), true)
  assert.equal(keeps({ ...dinner, time_fixed: false }), false)
  assert.equal(keeps(park, { locks: new Map([['park', true]]) }), true)
})

test('a flight never moves, and being late counts from when to be at the airport', () => {
  const fly = item('fly', '20:00', null, { kind: 'flight' })
  const flight = { item_id: 'fly', trip_id: 't', flight_number: 'XX 1', from_airport: 'LIS', from_time_zone: 'Europe/Lisbon', departs_at: `${DAY}T19:00:00Z`, to_airport: 'OPO', to_time_zone: 'Europe/Lisbon', arrives_at: `${DAY}T20:00:00Z`,
    from_terminal: null, to_terminal: null, live_status: null, status_checked_at: null, expected_departs_at: null, expected_arrives_at: null } as Flight
  const p = run([palace, park, fly], 'palace', '12:00', '17:00', { flights: [flight], locks: new Map([['fly', false]]) })
  assert.deepEqual(seen(p), ['park 17:30', 'fly 20:00 always 30'])
  assert.equal(p.later[1]!.by, '18:00')
})

test('stays, crossed off events and midnight', () => {
  const hotel = item('hotel', '15:00', '11:00', { kind: 'lodging', end_day: '2030-06-04' })
  const done = { ...park, id: 'done', crossed: ['event' as const] }
  assert.deepEqual(seen(run([palace, hotel, done, bar], 'palace', '12:00', '16:00')), ['bar 22:00'])
  const late = run([palace, bar, item('club', '23:30')], 'palace', '12:00', '16:00')
  assert.deepEqual(seen(late), ['bar 22:00', 'club 23:30 always'])
  assert.equal(late.later[1]!.midnight, true)
  // Checking out of the last hotel is a deadline, but the day goes on after it.
  const leaving = item('last', '15:00', '11:00', { kind: 'lodging', day: '2030-06-01', end_day: DAY })
  assert.deepEqual(seen(run([item('coffee', '09:00', '10:00'), leaving, park], 'coffee', '09:00', '11:30')), ['last 11:00 always 30', 'park 17:00'])
  assert.deepEqual([palace, hotel, { ...park, start_time: null }, { ...park, plan: 'B' as const }, { ...park, day: null }].map(canRunLate), [true, false, false, false, false])
})

test('an event without a time keeps its place in the order', () => {
  const loose = item('loose', null, null, { position: 930.5 })
  const order = (items: Item[], p: Plan) => buildSchedule({ days: [DAY], flights: [], items: items.map((i) => ({ ...i, ...p.changes.find((c) => c.item.id === i.id)?.to })) })[0]!.entries.map((e) => e.key)
  for (const [end, all] of [['17:30', [palace, park, loose, dinner]], ['12:15', [palace, park, loose]], ['16:00', [palace, park, loose, bar]]] as const) {
    const p = run([...all], 'palace', '12:00', end)
    const ids = order([...all], p)
    assert.ok(ids.indexOf('loose') > ids.indexOf('park') || end === '17:30', end)
    assert.ok(all.length < 4 || ids.indexOf('loose') < ids.indexOf(all[3]!.id), end)
  }
})

test('saving names every version it saw, and undo only gives back what nobody changed since', () => {
  const items = [palace, park, dinner]
  const p = run(items, 'palace', '12:00', '16:00')
  const locks = new Map([['dinner', true]])
  const changes = lateChanges(palace, p, items, locks, false)
  assert.deepEqual(changes.map((c) => [c.id, c.seen, c.start_time, c.time_fixed]), [['palace', 'v-palace', '12:00:00', undefined], ['park', 'v-park', '16:30:00', undefined], ['dinner', 'v-dinner', '18:00:00', true]])
  assert.deepEqual(lateChanges(palace, p, items, new Map(), true).map((c) => c.id), ['palace'])
  const moved = movedBy(DAY, items, changes)
  const after = items.map((i) => ({ ...i, ...changes.find((c) => c.id === i.id), updated_at: 'new' }) as Item)
  assert.deepEqual(undoTimes(moved, after)!.map((c) => [c.seen, c.start_time, c.end_time]), [['new', '12:00:00', '15:00:00'], ['new', '15:30:00', '16:30:00'], ['new', '18:00:00', '19:30:00']])
  assert.equal(undoTimes(moved, after.map((i) => (i.id === 'park' ? { ...i, start_time: '17:00:00' } : i))), null)
})
