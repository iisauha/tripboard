import { airportStop } from '../maps/dayRoute.ts'
import { directionsUrl, hasPosition, legEstimate, routeStops, samePlace, travelMinutes, type Stop } from '../maps/routes.ts'
import type { Item, TravelMode } from '../supabase'
import { hasLeg, isTravel, type Day, type Entry } from './schedule.ts'

// The travel lines between events. Nothing here is stored: a way nobody saved is a guess from the
// distance, so it follows the day's order by itself.
export type Way = { mode: TravelMode; minutes: number | null; url: string | null; item?: Item }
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
      return isTravel(e.item) ? { after: here(e.item) } : { at: here(e.item), after: here(e.item) }
    case 'land': return { after: airportStop(e.flight.to_airport) }
    case 'bags': return { at: here(e.item), after: here(e.item) }
    // Without a time nobody said when they go back to check out.
    case 'checkout': return { at: e.item.end_time ? here(e.item) : undefined, after: here(e.item) }
    case 'layover': case 'ride': return {}
  }
}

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
    const mode = likelyMode(a, b)
    ways.set(e.key, { mode, minutes: travelMinutes(a, b, mode), url: directionsUrl([from, at], mode), item: e.type === 'item' && !e.flight && e.item.kind !== 'note' ? e.item : undefined })
  })
  return ways
}

// How long a saved way takes: what someone set, or else about how long from the distance.
export function wayMinutes(way: Item, from: Stop | undefined, locate: Locate = (s) => s) {
  if (way.travel_minutes !== null || !from || !way.travel_mode) return way.travel_minutes
  const [a, b] = [locate(from), locate(way)]
  return hasPosition(a) && hasPosition(b) && !samePlace(a, b) ? travelMinutes(a, b, way.travel_mode) : null
}
