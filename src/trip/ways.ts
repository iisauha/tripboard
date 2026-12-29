import { airportStop } from '../maps/dayRoute.ts'
import { directionsUrl, hasPosition, legEstimate, routeStops, samePlace, travelMinutes, type Stop } from '../maps/routes.ts'
import type { Item, TravelMode, WayPart } from '../supabase'
import { entrance, exit } from './inside.ts'
import { hasLeg, isTravel, type Day, type Entry } from './schedule.ts'

// The travel lines between events. Nothing here is stored: a way nobody saved is a guess from the
// distance, so it follows the day's order by itself.
export type Way = { mode: TravelMode; minutes: number | null; typed: boolean; url: string | null; from: Stop; item?: Item; part: WayPart }
// Fills in where a stop is when it was looked up but not saved.
export type Locate = <S extends Stop>(stop: S) => S

const LONG_WALK = 30 // minutes
const ANOTHER_CITY = 100 // km. Further than this, nobody can guess how you go.
export const likelyMode = (from: Stop | undefined, to: Stop): TravelMode => ((from && legEstimate(from, to)?.walkMinutes) || 0) > LONG_WALK ? 'taxi' : 'walk'

// Where you have to be for a row, and where you are after it. Nothing when nobody said.
function endsOf(e: Entry): { at?: Stop; after?: Stop } {
  const here = (s: Stop | undefined) => (s && routeStops([s]).length ? s : undefined)
  switch (e.type) {
    case 'item':
      if (e.flight) return { at: airportStop(e.flight.from_airport), after: e.overnight ? undefined : airportStop(e.flight.to_airport) }
      // A ride is the way itself, so nothing leads to it.
      if (e.ride) return { after: e.ride.end === 'to_airport' ? airportStop(e.ride.flight.from_airport) : here(e.ride.place) }
      return isTravel(e.item) ? { after: here(e.item) } : { at: here(entrance(e.item)), after: here(exit(e.item)) }
    case 'land': return { after: airportStop(e.flight.to_airport) }
    case 'bags': return { at: here(e.item), after: here(e.item) }
    // Without a time nobody said when they go back to check out.
    case 'checkout': return { at: e.item.end_time ? here(e.item) : undefined, after: here(e.item) }
    case 'layover': case 'ride': return {}
  }
}

// The row a way starts at. Minutes someone set only count from there, so they never end up
// between two other places when the day changes.
export function startOf(d: Day, key: string) {
  const before = d.entries.slice(0, Math.max(0, d.entries.findIndex((e) => e.key === key))).filter((e) => e.type !== 'ride' && e.type !== 'layover').at(-1)
  return before?.key ?? `start ${d.woke?.id ?? ''}`.trim()
}
export const partOf = (e: Entry): WayPart => (e.type === 'bags' || e.type === 'checkout' ? e.type : 'event')
export const rowKey = (item: Item, part: WayPart) => (part === 'bags' ? `${item.id}-bags` : part === 'checkout' ? `${item.id}-out` : item.id)
export function setMinutes(d: Day, item: Item, part: WayPart = 'event') {
  const set = item.ways?.[part]
  return set?.minutes !== undefined && set.from === startOf(d, rowKey(item, part)) ? set.minutes : null
}
// Whether travel_mode says how to get to this row. Otherwise it is in `ways`.
export const usesMode = (item: Item, part: WayPart) => part === 'event' && item.kind !== 'note'

// The way to each row from the one above it, by the row's key.
export function waysOn(d: Day, locate: Locate = (s) => s): Map<string, Way> {
  const ways = new Map<string, Way>()
  d.entries.forEach((e, n) => {
    const before = d.entries[n - 1]
    const { at } = endsOf(e)
    const from = before && endsOf(before).after
    if (!from || !at || hasLeg(d.entries, n) || samePlace(from, at)) return
    const [a, b] = [locate(from), locate(at)]
    const far = legEstimate(a, b)
    // Next door needs no line.
    if (!far || far.walkMinutes < 2 || far.km > ANOTHER_CITY) return
    const item = 'item' in e && !(e.type === 'item' && e.flight) ? e.item : undefined
    const part = partOf(e)
    const mode = (item && (usesMode(item, part) ? item.travel_mode : item.ways?.[part]?.mode)) || likelyMode(a, b)
    const set = item ? setMinutes(d, item, part) : null
    ways.set(e.key, { mode, minutes: set ?? travelMinutes(a, b, mode), typed: set !== null, url: directionsUrl([from, at], mode), from, item, part })
  })
  return ways
}

// About how long a saved way takes.
export function wayMinutes(way: Item, from: Stop | undefined, locate: Locate = (s) => s) {
  if (way.travel_minutes !== null || !from || !way.travel_mode) return way.travel_minutes
  const [a, b] = [locate(from), locate(way)]
  return hasPosition(a) && hasPosition(b) && !samePlace(a, b) ? travelMinutes(a, b, way.travel_mode) : null
}
