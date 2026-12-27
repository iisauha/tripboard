import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calendarFile } from '../src/tools/calendar.ts'
import { balances, settle, splitEvenly, type Expense } from '../src/tools/money.ts'

const expense = (paid_by: string, amount: number, shares: Record<string, number>, home_rate = 1): Expense => ({
  id: paid_by + amount, item_id: null, title: 'x', category: 'food', amount, currency: 'EUR', home_rate, spent_on: '2030-06-01',
  paid_by, expense_shares: Object.entries(shares).map(([user_id, amount]) => ({ user_id, amount })),
})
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
test('the calendar file is well formed', () => {
  const trip = { id: 't', title: 'Trip, one', start_date: '2030-06-01', end_date: '2030-06-02', home_currency: 'USD' }
  const item = { id: 'i', kind: 'food', status: 'idea', title: 'Café; a very long name '.repeat(6), notes: 'a\nb', address: null, url: null, day: '2030-06-30', start_time: null, plan: 'A' }
  const ics = calendarFile(trip, [item, { ...item, id: 'idea', day: null }, { ...item, id: 'b', plan: 'B' }] as never, [])
  assert.equal(ics.match(/BEGIN:VEVENT/g)?.length, 1)
  assert.match(ics, /DTEND;VALUE=DATE:20300701/)
  assert.match(ics, /DESCRIPTION:a\\nb/)
  assert.ok(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75))
})
