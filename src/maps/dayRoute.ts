import type { Flight, Item, TravelMode } from '../supabase'
import type { Day } from '../trip/schedule'
import { stopsOf } from '../trip/inside.ts'
import { airportSpots } from './airportSpots.ts'
import { legEstimate, MOST_STOPS, routeParts, routeStops, samePlace, type Leg, type Stop } from './routes.ts'

// `keys` name the stop, so a choice finds it again after the order changes. It has several when
// events in a row at one place are one stop.
// `label` says what you do there, when the title is only the place. `inside` is the id of a place inside an event.
export type DayStop = Stop & { airport?: boolean; label?: string; visit?: 'bags' | 'checkin'; inside?: string; keys: string[] }
// Where the route starts and ends, as one of a stop's keys. Null is the day's own start or end.
export type Ends = { start: string | null; end: string | null }
export const nameOfStop = (s: DayStop) => s.label ?? s.title
export type DayRoute = {
  stops: DayStop[]
  // Every stop of the day, and the first and last of them on the route.
  all: DayStop[]
  from: number
  to: number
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
    else counted[counted.length - 1] = { ...last, keys: [...last.keys, ...s.keys], label: last.label ?? s.label, visit: last.visit ?? s.visit }
  }
  return counted
}

const FAR_ON_FOOT = 45 // minutes
export const airportStop = (code: string, key = code): DayStop => {
  const [lat, lng] = airportSpots[code.toUpperCase()] ?? []
  return { title: `${code} airport`, address: `${code} airport`, lat, lng, airport: true, travel_mode: 'drive', keys: [key] }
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
export function dayRoute(day: Day, ends?: Ends): DayRoute {
  // A flight ends one route and starts another where it lands.
  const routes: DayStop[][] = [[]]
  // An event without a place stays in line, so it only counts as missing between the two ends.
  const lost = (title: string, key: string) => add({ title, address: null, keys: [key] })
  const add = (s: DayStop) => routes.at(-1)!.push(s)
  const land = (f: Flight) => routes.push([airportStop(f.to_airport, `${f.item_id}-to`)])
  const visit = (i: Item) => {
    const stops = stopsOf(i)
    if (i.kind === 'lodging' && stops.length) add({ ...i, keys: [i.id], label: `Check in at ${i.title}`, visit: 'checkin' })
    else if (stops.length) stops.forEach((s) => add({ ...s, keys: [s.inside ?? i.id] }))
    else if (i.kind !== 'note') lost(i.title, i.id)
  }

  // The day starts where you slept.
  if (day.woke) add({ ...day.woke, keys: [`${day.woke.id}-woke`], travel_mode: null })
  for (const e of day.entries) {
    if (e.type === 'land') land(e.flight)
    // Without a time nobody said when they go back to check out.
    else if (e.type === 'checkout' && e.item.end_time) add({ ...e.item, keys: [`${e.item.id}-out`], travel_mode: e.item.ways?.checkout?.mode ?? null })
    else if (e.type === 'bags') add({ ...e.item, keys: [`${e.item.id}-bags`], travel_mode: e.item.ways?.bags?.mode ?? null, label: `Drop bags at ${e.item.title}`, visit: 'bags' })
    else if (e.type === 'item' && e.flight) {
      add(airportStop(e.flight.from_airport, `${e.flight.item_id}-from`))
      if (e.overnight) routes.push([])
      else land(e.flight)
    } else if (e.type === 'item' && e.ride) {
      const { flight, end, place } = e.ride
      if (end === 'to_airport') add({ ...airportStop(flight.from_airport, e.item.id), travel_mode: e.item.travel_mode })
      else if (place && routeStops([place]).length) add({ ...place, keys: [e.item.id], travel_mode: e.item.travel_mode })
      else lost(place?.title ?? e.item.title, e.item.id)
    } else if (e.type === 'item') visit(e.item)
  }

  // The part someone picked. An end that is gone from the day falls back to the day's own, and two
  // that swapped places still hold what is between them.
  const all = routes.flatMap(countStops)
  const find = (key: string | null | undefined, other: number) => { const n = key ? all.findIndex((s) => s.keys.includes(key)) : -1; return n < 0 ? other : n }
  const [from, to] = [find(ends?.start, 0), find(ends?.end, all.length - 1)].sort((a, b) => a - b) as [number, number]
  const line = routes.flat()
  const first = from > 0 ? line.findIndex((s) => s.keys[0] === all[from]!.keys[0]) : 0
  const last = to < all.length - 1 ? line.findIndex((s) => s.keys[0] === all[to]!.keys.at(-1)) : line.length - 1
  const inside = new Set(line.slice(first, last + 1))
  const missing = line.filter((s) => inside.has(s) && !routeStops([s]).length).map((s) => s.title)
  const taken = routes.map((r) => countStops(r.filter((s) => inside.has(s))))

  // A place alone, such as an airport between two flights, is not a route.
  const drawn = taken.filter((r) => routeStops(r).length > 1)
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
  return { stops: drawn.length ? drawn.flat() : taken.flat(), all, from, to, missing, mode, whole: most.length === 1 ? most[0]!.url : undefined, parts }
}
