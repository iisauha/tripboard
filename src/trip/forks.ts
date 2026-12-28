import type { Item } from '../supabase'
import { sortDay } from './order.ts'
import { isRide, type Day } from './schedule.ts'

// A fork in the road: from some point in a day there are two plans, each with any number of
// events. `plan` is the one that is on. An event's `fork_branch` never changes with a switch,
// while its own `plan` says if it is on the itinerary ('A') or waiting ('B'), so the schedule,
// the route, the costs and the calendar follow a switch without knowing about forks.
export type Branch = 'A' | 'B'
export type Fork = { id: string; trip_id: string; day: string; position: number; reason: string | null; plan: Branch }

export const otherPlan = (b: Branch): Branch => (b === 'A' ? 'B' : 'A')
export const planOf = (fork: Fork, branch: Branch, items: Item[]) =>
  sortDay(items.filter((i) => i.fork_id === fork.id && i.fork_branch === branch))

// "If it rains" inside a sentence: "Plan B if it rains".
export const inWords = (reason: string | null) => (reason ? ` ${reason[0]!.toLowerCase()}${reason.slice(1)}` : '')

// What can start or join a plan. Flights, their rides and stays happen either way.
const canFork = (i: Item) => i.kind !== 'flight' && !isRide(i)
// The events from one point in the day on, which are what a plan B would replace.
// It stops at the next fork, so two never overlap.
export const replaceable = (event: Item, items: Item[]) => {
  const day = sortDay(items.filter((i) => i.day === event.day && i.plan === 'A'))
  const rest = day.slice(day.findIndex((i) => i.id === event.id))
  const next = rest.findIndex((i) => i.fork_id)
  return (next < 0 ? rest : rest.slice(0, next)).filter((i) => canFork(i) && (i.kind !== 'lodging' || i.id === event.id))
}

// Each fork's row sits before this entry of the day, or at the end under ''.
export function forkSpots(d: Day, forks: Fork[]) {
  const spots = new Map<string, Fork[]>()
  for (const f of forks) {
    if (f.day !== d.day) continue
    const own = d.entries.find((e) => e.type === 'item' && e.item.fork_id === f.id)
    const key = (own ?? d.entries.find((e) => e.at > f.position))?.key ?? ''
    spots.set(key, [...(spots.get(key) ?? []), f])
  }
  return spots
}
