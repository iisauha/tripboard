import { hasHouseNumber, routeStops, type Stop } from '../maps/routes.ts'
import type { Item, ItemPlace } from '../supabase'

// Places inside an event, such as two houses to see while exploring one part of town. They are a
// list in the order you go, without times of their own.
export const canHold = (i: Item) => i.kind === 'activity' || i.kind === 'food'
export const inOrder = (places: ItemPlace[]) => [...places].sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))

// Where an event takes you. The places inside replace an event that only names an area, since its
// middle is nowhere anyone goes. An event with a house number is a stop of its own, and comes first.
export function stopsOf(i: Item): (Stop & { inside?: string })[] {
  const inside = (i.places ?? []).filter((p) => routeStops([p]).length)
  if (!inside.length) return routeStops([i])
  const own = i.address && hasHouseNumber(i.address) ? [i] : []
  return [...own, ...inside.map((p, n) => ({ title: p.title, address: p.address, lat: p.lat, lng: p.lng, inside: p.id, travel_mode: n || own.length ? null : i.travel_mode }))]
}

// The event as the place where you arrive at it, or leave it, for the ways to and from it.
const at = (i: Item, stop: Stop | undefined): Item => (!stop || stop === i ? i
  : { ...i, place_name: stop.place_name || stop.title, address: stop.address, lat: stop.lat, lng: stop.lng })
export const entrance = (i: Item) => at(i, stopsOf(i)[0])
export const exit = (i: Item) => at(i, stopsOf(i).at(-1))

// Between the two places above it, or before the first.
export function positionUp(places: ItemPlace[], n: number) {
  const above = places[n - 1]!.position
  return n > 1 ? (places[n - 2]!.position + above) / 2 : above - 1
}
