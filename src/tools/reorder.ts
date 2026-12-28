import { hasPosition, legEstimate } from '../maps/routes.ts'
import type { Item } from '../supabase'

// Finds a shorter order for one day. Stops trade places, and each takes over the
// time slot it lands in, so the day keeps its shape. Fixed stops never move.
export type Change = Pick<Item, 'id' | 'start_time' | 'end_time' | 'position' | 'travel_minutes' | 'travel_note'> & { seen: string }

// Moving these would break a promise or make no sense, so they can't be freed.
export const cannotMove = (i: Item) => i.kind === 'flight' || i.kind === 'note' || Boolean(i.reserved_time) || !hasPosition(i)
// Held in place unless the person frees them: bookings, stays and meals with a set time.
export const usuallyFixed = (i: Item) => cannotMove(i) || i.status === 'done' || Boolean(i.crossed?.includes('event')) || i.kind === 'lodging'
  || (i.time_fixed ?? (i.status === 'booked' || (i.kind === 'food' && Boolean(i.start_time))))

const km = (a: Item | undefined, b: Item) => (a ? legEstimate(a, b)?.km ?? 0 : 0)
export function dayLength(items: Item[]) {
  const placed = items.filter(hasPosition)
  return placed.reduce((sum, i, n) => sum + km(placed[n - 1], i), 0)
}

const EXACT = 8 // Up to 40,320 orders, checked in a blink.

export function shorterOrder<T extends Item>(day: T[], fixed: Set<string>): T[] {
  const free = day.filter((i) => !fixed.has(i.id) && !cannotMove(i))
  if (free.length < 2) return day
  let best = day
  let bestKm = dayLength(day)
  const consider = (order: T[]) => {
    const length = dayLength(order)
    if (length < bestKm - 1e-9) { best = order; bestKm = length; return true }
    return false
  }

  if (free.length <= EXACT) {
    const order: T[] = []
    const left = new Set(free)
    const walk = (at: number, last: T | undefined, sofar: number) => {
      if (sofar >= bestKm - 1e-9) return
      if (at === day.length) return void consider([...order])
      const here = day[at]!
      for (const next of free.includes(here) ? [...left] : [here]) {
        const placed = hasPosition(next)
        left.delete(next)
        order.push(next)
        walk(at + 1, placed ? next : last, sofar + (placed ? km(last, next) : 0))
        order.pop()
        if (free.includes(next)) left.add(next)
      }
    }
    walk(0, undefined, 0)
    return best
  }
  // Too many to try them all: keep swapping pairs and reversing runs while that helps.
  const slots = day.flatMap((i, n) => (free.includes(i) ? [n] : []))
  for (let improved = true; improved;) {
    improved = false
    for (let a = 0; a < slots.length; a++) {
      for (let b = a + 1; b < slots.length; b++) {
        const swapped = [...best]
        swapped[slots[a]!] = best[slots[b]!]!
        swapped[slots[b]!] = best[slots[a]!]!
        const reversed = [...best]
        for (let n = a; n <= b; n++) reversed[slots[n]!] = best[slots[a + b - n]!]!
        if (consider(swapped)) improved = true
        if (consider(reversed)) improved = true
      }
    }
  }
  return best
}

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

// Gives each stop the times of the slot it now fills. Stops without a time get
// a position that keeps them between their neighbors (see sortDay).
export function changesFor(before: Item[], after: Item[]): Change[] {
  const position = before.map(() => 0)
  for (let from = 0; from < before.length;) {
    if (before[from]!.start_time) { position[from] = Number(after[from]!.position); from++; continue }
    let to = from
    while (to < before.length && !before[to]!.start_time) to++
    const low = from ? minutes(before[from - 1]!.start_time!) : -1
    const high = to < before.length ? minutes(before[to]!.start_time!) : low + (to - from + 1)
    // Zero means "not placed", so step around it.
    for (let n = from; n < to; n++) position[n] = low + (high - low) * (n - from + 1) / (to - from + 1) || 0.001
    from = to
  }
  return after.flatMap((item, n) => {
    const slot = before[n]!
    const previous = before[before.findIndex((i) => i.id === item.id) - 1]?.id
    const sameLeg = previous === after[n - 1]?.id
    const change: Change = {
      id: item.id, seen: item.updated_at, start_time: slot.start_time, end_time: slot.end_time, position: position[n]!,
      // How long it took from the old stop before says nothing about the new one.
      travel_minutes: sameLeg ? item.travel_minutes : null, travel_note: sameLeg ? item.travel_note : null,
    }
    const same = change.start_time === item.start_time && change.end_time === item.end_time
      && (Boolean(change.start_time) || change.position === Number(item.position)) && sameLeg
    return same ? [] : [change]
  })
}

export const undoFor = (before: Item[], saved: { id: string; updated_at: string }[]): Change[] =>
  saved.flatMap(({ id, updated_at }) => {
    const i = before.find((x) => x.id === id)
    return i ? [{ id, seen: updated_at, start_time: i.start_time, end_time: i.end_time, position: Number(i.position), travel_minutes: i.travel_minutes, travel_note: i.travel_note }] : []
  })
