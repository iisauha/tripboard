import type { Item } from '../supabase'
import { isCrossed } from './crossed.ts'
import { curb, isRide, isTravel, type Day, type Entry } from './schedule.ts'

// When an event starts or ends at another time than planned, the rest of its day moves along.
// It moves by the same amount, so walks and breaks keep their length, up to the first event
// that keeps its time. That one takes up the delay, so nothing after it moves.
const DAY = 24 * 60
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const time = (m: number) => { const t = ((m % DAY) + DAY) % DAY; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}:00` }
// An end before the start is on the next day.
const endAfter = (start: number, end: string) => minutes(end) + (minutes(end) < start ? DAY : 0)

export const canRunLate = (i: Item) => Boolean(i.day && i.start_time) && i.plan === 'A' && i.kind !== 'lodging' && i.kind !== 'flight' && !isRide(i)

// What someone said, or else a guess: reservations, meals and anything with a ticket keep their time.
export const keepsTime = (i: Item, ticket: boolean) => i.time_fixed ?? (Boolean(i.reserved_time) || i.status === 'booked' || i.kind === 'food' || ticket)

export type Later = {
  entry: Entry & { item: Item }
  was: string; now: string
  // 'always' can't be let go: a flight, a ride to it, a check-out, or a time past midnight.
  keeps: boolean | 'always'
  // Minutes you'd get there too late. 0 is right as the one before it starts.
  late?: number
  // When to be there, if that isn't its own time: at the airport.
  by?: string
  midnight?: boolean
}
type Times = { start_time: string | null; end_time: string | null; position: number }
export type Plan = { event: Times; later: Later[]; changes: { item: Item; to: Times }[]; rest: boolean }

export function runLate({ day: d, id, start, end, locks = new Map(), tickets = () => false }: {
  day: Day; id: string; start: string; end: string; locks?: Map<string, boolean>; tickets?: (id: string) => boolean
}): Plan | null {
  const at = d.entries.findIndex((e) => e.key === id)
  const first = d.entries[at]
  if (first?.type !== 'item' || !first.item.start_time || !start) return null
  const event = first.item
  const oldStart = minutes(event.start_time!)
  const newStart = minutes(start)
  const oldEnd = event.end_time ? endAfter(oldStart, event.end_time) : null
  const newEnd = end ? endAfter(newStart, end) : null
  const after = d.entries.slice(at + 1)

  let by = newStart - oldStart
  if (newEnd !== null && oldEnd !== null) by = newEnd - oldEnd
  else if (newEnd !== null) {
    // Nobody planned an end, so the next event only moves if it would start too early.
    const next = after.find((e) => e.type === 'item' && e.item.start_time && e.item.kind !== 'lodging' && !isCrossed(e.item, 'event'))
    by = next?.type === 'item' ? Math.max(0, newEnd + way(next.item) - minutes(next.item.start_time!)) : 0
  }
  by = Math.ceil(by / 5) * 5 || 0 // whole five minutes, later rather than too early

  const plan: Plan = { event: { start_time: time(newStart), end_time: newEnd === null ? null : time(newEnd), position: event.position }, later: [], changes: [], rest: false }
  // When you are free to go, now and as it was planned. Without an end, that is the start.
  let free = newEnd ?? newStart
  let planned = oldEnd ?? oldStart
  let open = newEnd === null
  const arrive = (due: number, leg = 0) => {
    const late = free + leg - due
    return (late > 0 || (late === 0 && open)) && late > planned + leg - due ? late : undefined
  }
  const untimed: Item[] = []
  let stop: number | undefined
  for (const [n, e] of after.entries()) {
    if (e.type === 'checkout' && e.item.end_time) {
      const late = arrive(minutes(e.item.end_time))
      if (late) plan.later.push({ entry: e, was: e.item.end_time, now: e.item.end_time, keeps: 'always', late })
      continue
    }
    if (e.type !== 'item' || e.item.kind === 'lodging' || isCrossed(e.item, 'event')) continue
    const i = e.item
    if (!i.start_time && !e.flight) {
      // A way that follows an event moves with it already.
      if (isTravel(i)) { free += i.travel_minutes ?? 0; planned += i.travel_minutes ?? 0 }
      if (!i.after_item_id && Number(i.position)) untimed.push(i)
      continue
    }
    const was = e.flight ? e.at : minutes(i.start_time!)
    const length = i.end_time ? endAfter(was, i.end_time) - was : isTravel(i) ? i.travel_minutes : null
    const always = Boolean(e.flight) || isRide(i)
    const midnight = !always && (was + by >= DAY || was + by < 0)
    const keeps = always || midnight ? 'always' : locks.get(i.id) ?? keepsTime(i, tickets(i.id))
    if (keeps) {
      const airport = e.flight && curb(e.flight, 'to_airport')
      const due = airport && airport.day === d.day ? airport : undefined
      plan.later.push({ entry: e, was: time(was), now: time(was), keeps, late: arrive(due?.at ?? was, always ? 0 : way(i)), by: due?.time, midnight: midnight && !locks.get(i.id) || undefined })
      stop = was
      plan.rest = after.slice(n + 1).some((x) => x.type === 'item' && Boolean(x.item.start_time) && x.item.kind !== 'lodging')
      break
    }
    const now = was + by
    plan.later.push({ entry: e, was: time(was), now: time(now), keeps })
    if (by) plan.changes.push({ item: i, to: { start_time: time(now), end_time: i.end_time ? time(now + length!) : null, position: i.position } })
    free = now + (length ?? 0)
    planned = was + (length ?? 0)
    open = length === null
  }
  // Events without a time only have a place in the order, which they keep.
  if (by) for (const i of untimed) {
    const position = Math.min(Math.max(Number(i.position) + by, newStart + 0.5), (stop ?? DAY) - 0.5)
    plan.changes.push({ item: i, to: { start_time: null, end_time: i.end_time, position } })
  }
  return plan
}
// How long it takes to get there, when that is saved on the event.
const way = (i: Item) => (i.travel_mode && !isTravel(i) ? i.travel_minutes ?? 0 : 0)

const row = (item: Item, to: Times, time_fixed?: boolean) => ({ id: item.id, seen: item.updated_at, ...to, travel_minutes: item.travel_minutes, travel_note: item.travel_note, ...(time_fixed === undefined ? {} : { time_fixed }) })
const timesOf = (i: Item): Times => ({ start_time: i.start_time, end_time: i.end_time, position: Number(i.position) })

// What `reorder_day` saves: the event, what moves with it, and the locks someone changed.
export function lateChanges(event: Item, plan: Plan, items: Item[], locks: Map<string, boolean>, alone: boolean) {
  const moves = [{ item: event, to: plan.event }, ...(alone ? [] : plan.changes)]
  const marks = [...locks].flatMap(([id]) => items.find((i) => i.id === id && !moves.some((m) => m.item.id === id)) ?? [])
  return [...moves.map(({ item, to }) => row(item, to, locks.get(item.id))), ...marks.map((i) => row(i, timesOf(i), locks.get(i.id)))]
}

export type Moved = { day: string; times: { id: string; before: Times; after: Times }[] }
export const movedBy = (day: string, items: Item[], changes: ({ id: string } & Times)[]): Moved => ({
  day, times: changes.flatMap(({ id, start_time, end_time, position }) => {
    const i = items.find((x) => x.id === id)
    return i ? [{ id, before: timesOf(i), after: { start_time, end_time, position } }] : []
  }),
})
// Puts the times back, or null when someone has changed one of them since. Other changes,
// such as crossing it off, don't matter.
export function undoTimes(moved: Moved, items: Item[]) {
  const rows = moved.times.map(({ id, before, after }) => {
    const i = items.find((x) => x.id === id)
    return i && i.day === moved.day && i.start_time === after.start_time && i.end_time === after.end_time ? row(i, before) : null
  })
  return rows.every((r) => r !== null) ? rows : null
}
