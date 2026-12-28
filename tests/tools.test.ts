import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calendarFile } from '../src/tools/calendar.ts'
import { balances, divide, settle, spentEach, splitBy, splitEvenly, type Expense } from '../src/tools/money.ts'
import type { Item } from '../src/supabase.ts'
import { changesFor, dayLength, shorterOrder, undoFor, usuallyFixed } from '../src/tools/reorder.ts'
import { sortDay } from '../src/trip/order.ts'

const expense = (paid: string | Record<string, number>, amount: number, shares: Record<string, number>, home_rate = 1, over: Partial<Expense> = {}): Expense => {
  const paidBy: Record<string, number> = typeof paid === 'string' ? { [paid]: amount } : paid
  return {
    id: 'x', item_id: null, title: 'x', category: 'food', amount, currency: 'EUR', home_rate, spent_on: '2030-06-01', charged: true, settled: false, split_by: 'amount',
    created_at: '', updated_at: '', expense_shares: Object.keys({ ...shares, ...paidBy }).map((user_id) => ({ user_id, amount: shares[user_id] ?? 0, paid: paidBy[user_id] ?? 0, weight: null })), ...over,
  }
}
const sum = (o: Iterable<number>) => [...o].reduce((a, b) => a + b, 0)

test('an even split keeps every cent', () => {
  assert.deepEqual(splitEvenly(10, ['a', 'b', 'c']), { a: 3.34, b: 3.33, c: 3.33 })
  assert.deepEqual(splitEvenly(0.01, ['a', 'b']), { a: 0.01, b: 0 })
})
test('balances always sum to zero, even with awkward rates', () => {
  const all = [expense('a', 10, splitEvenly(10, ['a', 'b', 'c']), 1.08731), expense('b', 77.77, splitEvenly(77.77, ['a', 'b', 'c']), 0.0063)]
  assert.equal(sum(balances(all).values()), 0)
})
test('settling up clears every balance', () => {
  const all = [expense('a', 90, { a: 30, b: 30, c: 30 }), expense('b', 30, { c: 30 })]
  const paid = settle(all)
  assert.deepEqual(paid, [{ from: 'c', to: 'a', amount: 60 }])
  const after = [...all, ...paid.map((p) => expense(p.from, p.amount, { [p.to]: p.amount }))]
  assert.deepEqual(settle(after), [])
})
test('any split adds up to the cent', () => {
  assert.deepEqual(splitBy(100, { a: 70, b: 30 }), { a: 70, b: 30 })
  assert.deepEqual(splitBy(100, { a: 2, b: 1 }), { a: 66.67, b: 33.33 })
  assert.deepEqual(splitBy(0.05, { a: 33.33, b: 33.33, c: 33.34 }), { a: 0.02, b: 0.01, c: 0.02 })
  for (const total of [1, 99, 128455, 99_999_999_999]) assert.equal(sum(divide(total, [12.5, 0.01, 87.49, 3])), total)
  assert.deepEqual(divide(100, [0, 0]), [0, 0])
})
test('only charged, unsettled costs are owed, and shared payments cancel out', () => {
  const half = { a: 50, b: 50 }
  assert.deepEqual(settle([expense('a', 100, half, 1, { charged: false }), expense('a', 100, half, 1, { settled: true })]), [])
  assert.deepEqual(settle([expense({ a: 50, b: 50 }, 100, half)]), [])
  assert.deepEqual(settle([expense({ a: 80, b: 20 }, 100, half)]), [{ from: 'b', to: 'a', amount: 30 }])
  assert.deepEqual(settle([expense('a', 100, { b: 70, c: 30 })]), [{ from: 'b', to: 'a', amount: 70 }, { from: 'c', to: 'a', amount: 30 }])
})
test('what each person spent counts a cost once, also when both paid', () => {
  const all = [expense({ a: 5, b: 5 }, 10, { a: 5, b: 5 }), expense('a', 90, { a: 45, b: 45 }, 1, { settled: true }), expense('b', 40, { a: 20, b: 20 }, 1, { charged: false }),
    expense('b', 45, { a: 45 }, 1, { category: 'payment' })]
  assert.deepEqual([...spentEach(all)], [['a', 50], ['b', 50]])
})
test('the calendar file is well formed', () => {
  const trip = { id: 't', title: 'Trip, one', start_date: '2030-06-01', end_date: '2030-06-02', home_currency: 'USD' }
  const item = { id: 'i', kind: 'food', status: 'idea', title: 'Café; a very long name '.repeat(6), notes: 'a\nb', address: null, url: null, day: '2030-06-30', start_time: null, plan: 'A' }
  const ics = calendarFile(trip, [item, { ...item, id: 'idea', day: null }, { ...item, id: 'b', plan: 'B' }] as never, [])
  assert.equal(ics.match(/BEGIN:VEVENT/g)?.length, 1)
  assert.match(ics, /DTEND;VALUE=DATE:20300701/)
  assert.match(ics, /DESCRIPTION:a\\nb/)
  assert.ok(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75))
})

test('the calendar keeps end times, also past midnight', () => {
  const trip = { id: 't', title: 'Trip', start_date: '2030-06-01', end_date: '2030-06-30', home_currency: 'USD' }
  const item = { id: 'i', kind: 'activity', title: 'x', notes: null, address: null, day: '2030-06-30', start_time: '22:00:00', end_time: '23:30:00', plan: 'A' }
  assert.match(calendarFile(trip, [item] as never, []), /DTEND:20300630T233000/)
  assert.match(calendarFile(trip, [{ ...item, end_time: '01:00:00' }] as never, []), /DTEND:20300701T010000/)
  // A bag drop gets an entry of its own.
  assert.match(calendarFile(trip, [{ ...item, kind: 'lodging', bags_time: '10:00:00' }] as never, []), /DTSTART:20300630T100000\r\nDURATION:PT15M\r\nSUMMARY:Drop bags at /)
  assert.match(calendarFile(trip, [{ ...item, end_time: null }] as never, []), /DURATION:PT1H/)
})

const stop = (id: string, lng: number | null, more: object = {}) => ({
  id, kind: 'activity', status: 'idea', title: id, lat: lng === null ? null : 0, lng, start_time: null, end_time: null, reserved_time: null,
  position: 0, travel_minutes: null, travel_note: null, updated_at: `v-${id}`, ...more,
}) as unknown as Item
const ids = (items: Item[]) => items.map((i) => i.id).join('')
const locked = (items: Item[]) => new Set(items.filter(usuallyFixed).map((i) => i.id))

test('a zigzag becomes a line, and fixed stops keep their place', () => {
  const day = [stop('h', 0, { kind: 'lodging' }), stop('c', 0.3), stop('a', 0.1), stop('b', 0.2), stop('x', null), stop('z', 0.4, { reserved_time: '15:00:00' })]
  assert.equal(ids(shorterOrder(day, locked(day))), 'habcxz')
  const pinned = [stop('h', 0, { kind: 'lodging' }), stop('c', 0.3, { reserved_time: '10:00:00' }), stop('b', 0.2), stop('a', 0.1)]
  assert.equal(shorterOrder(pinned, locked(pinned))[1]!.id, 'c')
  // Unlocking can't free a reservation.
  assert.equal(shorterOrder(pinned, new Set())[1]!.id, 'c')
})
test('a long day also gets shorter and keeps every stop once', () => {
  const day = [5, 1, 9, 3, 11, 0, 7, 2, 10, 4, 8, 6].map((n) => stop(String.fromCharCode(97 + n), n / 10))
  const best = shorterOrder(day, new Set())
  assert.ok(dayLength(best) < dayLength(day) / 2)
  assert.equal([...ids(best)].sort().join(''), 'abcdefghijkl')
})
test('stops trade time slots, and the result sorts the way it was shown', () => {
  const day = [stop('h', 0, { kind: 'lodging', start_time: '09:00:00' }), stop('c', 0.3, { start_time: '10:00:00', end_time: '11:00:00', travel_minutes: 12 }), stop('b', 0.2), stop('a', 0.1, { start_time: '14:00:00' }), stop('d', 0.4)]
  const order = shorterOrder(day, locked(day))
  assert.equal(ids(order), 'habcd')
  const changes = changesFor(day, order)
  const after = day.map((i) => ({ ...i, ...changes.find((c) => c.id === i.id) }))
  assert.equal(ids(sortDay(after)), 'habcd')
  assert.equal(after.find((i) => i.id === 'a')!.start_time, '10:00:00')
  assert.equal(after.find((i) => i.id === 'c')!.travel_minutes, null)
  assert.ok(!changes.some((c) => c.id === 'h'))
  const undo = undoFor(day, changes.map((c) => ({ id: c.id, updated_at: 'new' })))
  const back = after.map((i) => ({ ...i, ...undo.find((c) => c.id === i.id) }))
  assert.deepEqual(back.map((i) => [i.start_time, i.end_time, i.position, i.travel_minutes]), day.map((i) => [i.start_time, i.end_time, i.position, i.travel_minutes]))
})
