import { airport } from '../airports.ts'
import { directionsUrl, routeStops, type Stop } from '../maps/routes.ts'
import type { Flight, Item, TravelMode } from '../supabase'
import { departs, isRide, isTravel, type Day, type Entry } from './schedule.ts'

// Ways to get somewhere: where they can go, and what they follow. Their names are in modes.ts.
export const wayUrl = (from: Stop | undefined, to: Stop, mode: TravelMode) =>
  from && routeStops([from, to]).length === 2 ? directionsUrl([from, to], mode) : fromHere(to, mode)

// A link without a start begins at the phone's own location, and Google Maps asks for it. So this
// app never sees where anyone is. Without a mode, Google picks the one that fits the distance.
export function fromHere(to: Stop | undefined, mode?: TravelMode | null) {
  if (!to || !routeStops([to]).length) return null
  const url = new URL(directionsUrl([{ title: '', address: null }, to], mode ?? 'walk'))
  url.searchParams.delete('origin')
  if (!mode) url.searchParams.delete('travelmode')
  return url.href
}

export type Spot = { key: string; title: string; place_name?: string | null; note?: string; address: string | null; lat: number | null; lng: number | null; item?: Item; flight?: Flight }
const spotOf = (item: Item, note?: string): Spot => ({ key: item.id, title: item.title, place_name: item.place_name, note, address: item.address, lat: item.lat ?? null, lng: item.lng ?? null, item })
export const samePlace = (a: Stop, b: Stop) => routeStops([a, b]).length === 1 && routeStops([a]).length === 1

// What a new way can follow: everything on the day except the ways themselves.
export type After = { key: string; id?: string; title: string }
const flightItem = (e: Entry) => (e.type === 'land' ? e.flight.item_id : e.type === 'item' || e.type === 'checkout' ? e.item.id : null)
export const aftersOn = (d: Day): After[] => d.entries.flatMap((e) => {
  const id = flightItem(e)
  // A stay has two rows that day, and the way there follows its check-in. So a way that starts at
  // the bag drop follows no event, and keeps its own place in the day.
  if (e.type === 'bags') return [{ key: e.key, title: `Drop bags, ${e.item.title}` }]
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
  return [...stays.filter((s) => ![s.id, `${s.id}-bags`].includes(d.entries[at]?.key ?? '')).map((s) => spotOf(s, 'your stay')), ...events, ...airports]
}

// "Back" is somewhere you have already been that day, or woke up at.
export const isBack = (d: Day, spot: Spot, after?: string) => Boolean(spot.item) && (d.woke?.id === spot.item!.id
  || d.entries.slice(0, d.entries.findIndex((e) => e.key === after) + 1).some((e) => (e.type === 'item' || e.type === 'bags') && e.item.id === spot.item!.id))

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
