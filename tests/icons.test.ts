import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { choicesFor, eventIcon, kindOf } from '../src/trip/eventIcons.ts'

test('the database accepts exactly the icons the app offers', () => {
  const folder = new URL('../supabase/migrations/', import.meta.url)
  const checks = readdirSync(folder).sort().map((f) => readFileSync(new URL(f, folder), 'utf8').match(/items_icon_check check \(icon in \(([^)]+)\)/)?.[1]).filter(Boolean)
  const allowed = [...checks.at(-1)!.matchAll(/'(\w+)'/g)].map((m) => m[1]!)
  assert.deepEqual(allowed.sort(), Object.keys(kindOf).filter((n) => n !== kindOf[n]).sort())
})

test('the picker has whole lines of five, and no icon belongs to two kinds', () => {
  const [food, activity] = [choicesFor('food'), choicesFor('activity')]
  assert.equal(food.length % 5, 0)
  assert.equal(activity.length % 5, 0)
  assert.equal(Object.keys(kindOf).length, food.length + activity.length)
  assert.deepEqual(choicesFor('lodging'), [])
})

test('an event shows the picked icon, or else its kind', () => {
  assert.equal(eventIcon({ kind: 'food', icon: 'coffee' }), 'coffee')
  assert.equal(eventIcon({ kind: 'food', icon: null }), 'food')
  assert.equal(eventIcon({ kind: 'food', icon: 'castle' }), 'food')
  assert.equal(eventIcon({ kind: 'food', icon: 'not one of ours' }), 'food')
})
