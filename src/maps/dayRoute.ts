import type { Flight, Item, TravelMode } from '../supabase'
import type { Day } from '../trip/schedule'
import { stopsOf } from '../trip/inside.ts'
import { airportSpots } from './airportSpots.ts'
import { legEstimate, MOST_STOPS, routeParts, routeStops, samePlace, type Leg, type Stop } from './routes.ts'

// `label` says what you do there, when the title is only the place. `inside` is the id of a place inside an event.
export type DayStop = Stop & { airport?: boolean; label?: string; visit?: 'bags' | 'checkin'; inside?: string }
export type DayRoute = {
  stops: DayStop[]
  // Events the route can't include, because nobody said where they are.
  missing: string[]
  mode: TravelMode
  // The whole day in one link. Missing when a flight or Google's limit makes that impossible.
  whole?: string
  parts: (maxStops: number) => Leg<DayStop>[]
}

// The stops as people count them. Two in a row at one place are one stop, except dropping bags
// and checking in: you go there for each, so each has its own number. Google gets the place once.
function countStops(route: DayStop[]) {
  const counted: DayStop[] = []
  for (const s of route.filter((x) => routeStops([x]).length)) {
    const last = counted.at(-1)
    if (!last || !samePlace(last, s) || (last.visit === 'bags' && s.visit === 'checkin')) counted.push(s)
    // A ride to the hotel and what you do there are one stop, named after what you do.
    else counted[counted.length - 1] = { ...last, label: last.label ?? s.label, visit: last.visit ?? s.visit }
  }
  return counted
}

const FAR_ON_FOOT = 45 // minutes
export const airportStop = (code: string): DayStop => {
  const [lat, lng] = airportSpots[code.toUpperCase()] ?? []
  return { title: `${code} airport`, address: `${code} airport`, lat, lng, airport: true, travel_mode: 'drive' }
}

// One Google Maps link holds one way of travelling. A day that mixes them opens by car,
// since transit takes no stops in between and walking may not get there at all.
function wayOf(routes: DayStop[][]): TravelMode {
  const legs = routes.flatMap((r) => r.slice(1).map((to, n): TravelMode => {
    if (to.travel_mode) return to.travel_mode as TravelMode
    return (legEstimate(r[n]!, to)?.walkMinutes ?? 0) > FAR_ON_FOOT ? 'drive' : 'walk'
  }))
  const only = new Set(legs).size === 1 ? legs[0]! : legs.length ? 'drive' : 'walk'
  return only === 'walk' || only === 'bike' || (legs.length === 1 && ['transit', 'train', 'ferry'].includes(only)) ? only : 'drive'
}

// The day's route, worked out from what the itinerary shows, in that order. Nothing is
// stored, so reordering, adding, removing or swapping in a backup changes it by itself.
export function dayRoute(day: Day): DayRoute {
  // A flight ends one route and starts another where it lands.
  const routes: DayStop[][] = [[]]
  const missing: string[] = []
  const add = (s: DayStop) => routes.at(-1)!.push(s)
  const land = (f: Flight) => routes.push([airportStop(f.to_airport)])
  const visit = (i: Item) => {
    const stops = stopsOf(i)
    if (i.kind === 'lodging' && stops.length) add({ ...i, label: `Check in at ${i.title}`, visit: 'checkin' })
    else if (stops.length) stops.forEach(add)
    else if (i.kind !== 'note') missing.push(i.title)
  }

  // The day starts where you slept.
  if (day.woke) add({ ...day.woke, travel_mode: null })
  for (const e of day.entries) {
    if (e.type === 'land') land(e.flight)
    // Without a time nobody said when they go back to check out.
    else if (e.type === 'checkout' && e.item.end_time) add({ ...e.item, travel_mode: e.item.ways?.checkout?.mode ?? null })
    else if (e.type === 'bags') add({ ...e.item, travel_mode: e.item.ways?.bags?.mode ?? null, label: `Drop bags at ${e.item.title}`, visit: 'bags' })
    else if (e.type === 'item' && e.flight) {
      add(airportStop(e.flight.from_airport))
      if (e.overnight) routes.push([])
      else land(e.flight)
    } else if (e.type === 'item' && e.ride) {
      const { flight, end, place } = e.ride
      if (end === 'to_airport') add({ ...airportStop(flight.from_airport), travel_mode: e.item.travel_mode })
      else if (place && routeStops([place]).length) add({ ...place, travel_mode: e.item.travel_mode })
      else missing.push(place?.title ?? e.item.title)
    } else if (e.type === 'item') visit(e.item)
  }

  // A place alone, such as an airport between two flights, is not a route.
  const drawn = routes.map(countStops).filter((r) => routeStops(r).length > 1)
  const mode = wayOf(drawn.map(routeStops))
  const parts = (maxStops: number) => {
    let before = 0
    return drawn.flatMap((r) => {
      // The number of the last stop at each place, since a link takes the place once.
      const numbers = r.flatMap((s, n) => (r[n + 1] && samePlace(s, r[n + 1]!) ? [] : [before + n + 1]))
      const legs = routeParts(r, maxStops, mode).map((l) => ({ ...l, from: l.from === 1 ? before + 1 : numbers[l.from - 1]!, to: numbers[l.to - 1]! }))
      before += r.length
      return legs
    })
  }
  const most = parts(MOST_STOPS)
  return { stops: drawn.length ? drawn.flat() : routes.flatMap(countStops), missing, mode, whole: most.length === 1 ? most[0]!.url : undefined, parts }
}
