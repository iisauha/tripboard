import { airport } from '../airports.ts'
import { directionsUrl, routeStops, type Stop } from '../maps/routes.ts'
import type { Flight, Item, TravelMode } from '../supabase'
import { departs, isRide, isTravel, type Day, type Entry } from './schedule.ts'

// Ways to get somewhere: how they are named, where they can go, and what they follow.
const ways: Record<TravelMode, { list: string; name: string }> = {
  walk: { list: 'Walk', name: 'Walk' }, transit: { list: 'Metro, tram or bus', name: 'Transit' }, taxi: { list: 'Taxi or Uber', name: 'Taxi' },
  train: { list: 'Train', name: 'Train' }, drive: { list: 'Drive', name: 'Drive' },
  // Not offered any more, but a saved one keeps its name.
  bike: { list: 'Bike', name: 'Bike' }, ferry: { list: 'Ferry', name: 'Ferry' }, shuttle: { list: 'Shuttle', name: 'Shuttle' },
}
export const modeName = (m: TravelMode) => ways[m].name
// The list to pick from. A saved way that is no longer offered stays in it.
export const modeOptions = (now?: TravelMode | null) => (['walk', 'transit', 'taxi', 'train', 'drive'] as TravelMode[])
  .concat(now && !['walk', 'transit', 'taxi', 'train', 'drive'].includes(now) ? [now] : []).map((m) => [m, ways[m].list, m === 'transit' ? 'Transit' : m === 'taxi' ? 'Taxi' : ways[m].list] as const)

export const travelTitle = (mode: TravelMode, place: string, back = false) => `${ways[mode].name} ${back ? 'back ' : ''}to ${place}`
// "Casa Azul" out of "Walk back to Casa Azul". Null for a name someone wrote themselves.
export const placeIn = (title: string) => title.match(new RegExp(`^(?:${Object.values(ways).map((w) => w.name).join('|')}) (?:back )?to (.+)$`))?.[1] ?? null

// Google starts from where you are when nobody knows where you'll be coming from.
export function wayUrl(from: Stop | undefined, to: Stop, mode: TravelMode) {
  if (!routeStops([to]).length) return null
  if (from && routeStops([from, to]).length === 2) return directionsUrl([from, to], mode)
  return directionsUrl([{ title: '', address: null }, to], mode).replace('origin=&', '')
}

export type Spot = { key: string; title: string; note?: string; address: string | null; lat: number | null; lng: number | null; item?: Item; flight?: Flight }
const spotOf = (item: Item, note?: string): Spot => ({ key: item.id, title: item.title, note, address: item.address, lat: item.lat ?? null, lng: item.lng ?? null, item })
export const samePlace = (a: Stop, b: Stop) => routeStops([a, b]).length === 1 && routeStops([a]).length === 1

// What a new way can follow: everything on the day except the ways themselves.
export type After = { key: string; id: string; title: string }
const flightItem = (e: Entry) => (e.type === 'land' ? e.flight.item_id : e.type === 'item' || e.type === 'checkout' ? e.item.id : null)
export const aftersOn = (d: Day): After[] => d.entries.flatMap((e) => {
  const id = flightItem(e)
  if (!id || (e.type === 'item' && isTravel(e.item))) return []
  const title = e.type === 'land' ? `Landing in ${airport(e.flight.to_airport)?.city ?? e.flight.to_airport}` : e.type === 'checkout' ? `Check-out, ${e.item.title}` : e.type === 'item' ? e.item.title : ''
  return [{ key: e.key, id, title }]
})

// Where it can go, most likely first: where you sleep, the day's events, its airports.
export function spotsOn(d: Day, after?: string): Spot[] {
  const at = d.entries.findIndex((e) => e.key === after)
  const stays = [d.stay, d.woke].filter((s, n, all): s is Item => Boolean(s) && all.indexOf(s) === n)
  const events = d.entries.flatMap((e, n) => e.type === 'item' && !e.flight && !isRide(e.item) && !isTravel(e.item) && !['note', 'lodging'].includes(e.item.kind) && n !== at
    ? [spotOf(e.item, n < at ? 'earlier today' : 'later today')] : [])
  const codes = new Map(d.entries.flatMap((e) => e.type === 'item' && e.flight && departs(e.flight).day === d.day ? [[e.flight.from_airport, e.flight] as const] : []))
  const airports = [...codes].map(([code, flight]): Spot => ({ key: code, title: `${airport(code)?.city ?? code} Airport`, address: `${code} airport`, lat: null, lng: null, flight }))
  return [...stays.filter((s) => s.id !== d.entries[at]?.key).map((s) => spotOf(s, 'your stay')), ...events, ...airports]
}

// "Back" is somewhere you have already been that day, or woke up at.
export const isBack = (d: Day, spot: Spot, after?: string) => Boolean(spot.item) && (d.woke?.id === spot.item!.id
  || d.entries.slice(0, d.entries.findIndex((e) => e.key === after) + 1).some((e) => e.type === 'item' && e.item.id === spot.item!.id))

// The next event on the day. Going there is saved on that event, so it still leads there
// after the day is put in another order.
export function nextAfter(d: Day, after?: string): Item | undefined {
  const next = d.entries.slice(d.entries.findIndex((e) => e.key === after) + 1).find((e) => e.type !== 'ride' && e.type !== 'layover')
  return next?.type === 'item' && !next.flight && !isTravel(next.item) && !isRide(next.item) ? next.item : undefined
}

// Its own place in the day, for when the event it follows is gone.
export function placeAfter(d: Day, after?: string) {
  const at = d.entries.findIndex((e) => e.key === after)
  const next = d.entries[at + 1]?.at ?? Infinity
  const here = d.entries[at]?.at
  if (here === undefined) return Number.isFinite(next) ? next - 1 || -1 : 1
  if (!Number.isFinite(here)) return 0 // last, like the event itself
  return Math.min(here + 1, (here + Math.max(next, here)) / 2) || .001
}
