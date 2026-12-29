import type { Flight, Item, OptionGroup, TravelMode } from '../supabase'
import { isoToZoned, zonedToIso } from '../time.ts'
import { directionsUrl, routeStops } from '../maps/routes.ts'
import { exit } from './inside.ts'
import { freshTitle, modeName, placeIn } from './modes.ts'
import { sortKey } from './order.ts'

// Puts the whole trip in one line, from leaving home to getting back. Nothing here
// is stored: landings, bag drops, check-outs and layovers come from the flights and stays.
export type End = 'to_airport' | 'from_airport'
type City = { time_zone: string | null; arrive_on: string | null }
// The end of a ride that isn't the airport.
export type Place = { title: string; place_name?: string | null; address: string | null; lat?: number | null; lng?: number | null; stay?: Item }
export type Ride = { flight: Flight; end: End; group: OptionGroup; place?: Place }
type What =
  | { type: 'item'; item: Item; flight?: Flight; overnight?: boolean; ride?: Ride }
  | { type: 'land'; flight: Flight }
  | { type: 'layover'; from: Flight; to: Flight; minutes: number }
  | { type: 'checkout'; item: Item }
  | { type: 'bags'; item: Item }
  | { type: 'ride'; flight: Flight; end: End; group?: OptionGroup }
// `at` is minutes into that day, on a clock where you are. The instants are missing
// when nobody set a time.
export type Entry = What & { key: string; day: string; at: number; starts?: number; ends?: number }
export type Day = { day: string; entries: Entry[]; planB: Item[]; stay?: Item; woke?: Item }

const MIN = 60_000
const LAYOVER = 12 * 60 // Longer than this and people leave the airport.
const CHECKOUT = 11 * 60 // Where a check-out without a time sits. The time itself isn't shown.

const wall = (iso: string, zone: string) => {
  const local = isoToZoned(iso, zone)
  return { day: local.slice(0, 10), time: local.slice(11, 16), at: Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16)) }
}
export const departs = (f: Flight) => wall(f.departs_at, f.from_time_zone)
export const lands = (f: Flight) => wall(f.arrives_at, f.to_time_zone)
export const shiftDay = (day: string, by: number) => new Date(Date.parse(`${day}T00:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10)

// Typical advice, and a guess: a change of time zone stands in for a border.
export const usualBuffer = (f: Flight, end: End) => {
  const near = f.from_time_zone === f.to_time_zone
  return end === 'to_airport' ? (near ? 120 : 180) : near ? 30 : 60
}
export const bufferOf = (f: Flight, end: End, group?: OptionGroup) => group?.buffer_minutes ?? usualBuffer(f, end)

// When to be at the airport, or when you walk out of it.
export function curb(f: Flight, end: End, group?: OptionGroup) {
  const buffer = bufferOf(f, end, group) * MIN
  return end === 'to_airport' ? wall(new Date(Date.parse(f.departs_at) - buffer).toISOString(), f.from_time_zone)
    : wall(new Date(Date.parse(f.arrives_at) + buffer).toISOString(), f.to_time_zone)
}
// When a ride that takes this long has to start.
export function rideStart(f: Flight, end: End, minutes: number, group?: OptionGroup) {
  if (end === 'from_airport') return curb(f, end, group)
  return wall(new Date(Date.parse(f.departs_at) - (bufferOf(f, end, group) + minutes) * MIN).toISOString(), f.from_time_zone)
}

// When a ride from the airport that takes this long gets there.
export const rideArrives = (f: Flight, minutes: number, group?: OptionGroup) =>
  wall(new Date(Date.parse(f.arrives_at) + (bufferOf(f, 'from_airport', group) + minutes) * MIN).toISOString(), f.to_time_zone)

export function layovers(flights: Flight[]) {
  const sorted = [...flights].sort((a, b) => Date.parse(a.departs_at) - Date.parse(b.departs_at))
  return sorted.flatMap((from, n) => {
    const to = sorted[n + 1]
    const minutes = to ? (Date.parse(to.departs_at) - Date.parse(from.arrives_at)) / MIN : -1
    return to && from.to_airport === to.from_airport && minutes >= 0 && minutes < LAYOVER ? [{ from, to, minutes }] : []
  })
}

// The clock a plan's time refers to: the last place you flew to or were due in by then.
function zoneFinder(flights: Flight[], cities: City[]) {
  const sorted = [...flights].sort((a, b) => Date.parse(a.departs_at) - Date.parse(b.departs_at))
  return (day: string, time: string) => {
    let zone = sorted[0]?.from_time_zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
    let since = ''
    for (const f of sorted) {
      if (Date.parse(zonedToIso(`${day}T${time}`, f.to_time_zone)) < Date.parse(f.arrives_at)) break
      zone = f.to_time_zone
      since = lands(f).day
    }
    for (const c of [...cities].sort((a, b) => (a.arrive_on ?? '').localeCompare(b.arrive_on ?? ''))) {
      if (c.time_zone && c.arrive_on && c.arrive_on > since && c.arrive_on <= day) zone = c.time_zone
    }
    return zone
  }
}

export const stayOn = (items: Item[], night: string) => items.find((i) => i.kind === 'lodging' && i.plan === 'A' && i.day
  && (i.end_day ? i.day <= night && night < i.end_day : i.day === night))

export const rideAirport = (f: Flight, end: End) => (end === 'to_airport' ? f.from_airport : f.to_airport)

// Where a ride starts or ends: the place someone picked, or else the stay that night.
export function ridePlace(items: Item[], f: Flight, end: End, group?: OptionGroup): Place | undefined {
  // A stay that was renamed since is still that stay.
  const renamed = group?.place_title && items.find((i) => i.kind === 'lodging' && i.place_name && [i.title, i.place_name].includes(group.place_title!))
  if (renamed) return { title: renamed.title, place_name: renamed.place_name, address: renamed.address, lat: renamed.lat, lng: renamed.lng }
  if (group?.place_title) return { title: group.place_title, address: group.place_address ?? null, lat: group.place_lat, lng: group.place_lng }
  const { day } = curb(f, end, group)
  const stay = stayOn(items, end === 'to_airport' ? shiftDay(day, -1) : day)
  return stay && { title: stay.title, place_name: stay.place_name, address: stay.address, lat: stay.lat, lng: stay.lng, stay }
}
// Null without a real place, since Google would guess from a name.
export function rideUrl(f: Flight, end: End, place: Place | undefined, mode: TravelMode) {
  if (!place || !routeStops([place]).length) return null
  const airport = { title: '', address: `${rideAirport(f, end)} airport` }
  return directionsUrl(end === 'to_airport' ? [place, airport] : [airport, place], mode)
}
export function rideTitle(item: Item, { flight, end, place }: Ride) {
  if (!item.travel_mode) return item.title
  const how = modeName(item.travel_mode)
  return end === 'to_airport' ? `${how} to ${flight.from_airport}` : place ? `${how} to ${place.title}` : `${how} from ${flight.to_airport}`
}

export function buildSchedule({ days, items, flights, groups = [], cities = [], canEdit = false }: {
  days: string[]; items: Item[]; flights: Flight[]; groups?: OptionGroup[]; cities?: City[]; canEdit?: boolean
}): Day[] {
  const zoneAt = zoneFinder(flights, cities)
  const instant = (day: string, time: string | null | undefined) =>
    time ? Date.parse(zonedToIso(`${day}T${time.slice(0, 5)}`, zoneAt(day, time.slice(0, 5)))) : undefined
  const entries: Entry[] = []
  const following: { entry: Entry; after: string }[] = []
  const flightOf = new Map(flights.map((f) => [f.item_id, f]))

  // A way to a saved place goes where that place is now, even after its address was corrected.
  const placed = (way: Item): Item => {
    if (!isTravel(way)) return way
    const name = placeIn(way.title)
    const title = freshTitle(way.title)
    const places = items.filter((i) => i.kind !== 'transport' && routeStops([i]).length)
    // An event that was given another name since still has the old one as its place's name.
    const to = name ? places.find((i) => i.title === name) ?? places.find((i) => i.place_name === name) : undefined
    return to ? { ...way, title: title.slice(0, -name!.length) + to.title, place_name: to.place_name, address: to.address, lat: to.lat, lng: to.lng } : { ...way, title }
  }
  for (const saved of items) {
    if (saved.plan !== 'A' || !saved.day) continue
    const item = placed(saved) as Item & { day: string }
    const flight = flightOf.get(item.id)
    if (flight) {
      const out = departs(flight)
      const back = lands(flight)
      entries.push({ type: 'item', item, flight, overnight: back.day > out.day, key: item.id, day: out.day, at: out.at,
        starts: Date.parse(flight.expected_departs_at ?? flight.departs_at), ends: Date.parse(flight.expected_arrives_at ?? flight.arrives_at) })
      if (back.day > out.day) entries.push({ type: 'land', flight, key: `${item.id}-land`, day: back.day, at: back.at,
        starts: Date.parse(flight.expected_arrives_at ?? flight.arrives_at) })
      continue
    }
    const group = item.option_group_id ? groups.find((g) => g.id === item.option_group_id && g.chosen_item_id === item.id) : undefined
    const rideFlight = group?.flight_item_id ? flightOf.get(group.flight_item_id) : undefined
    const starts = instant(item.day, item.start_time)
    const over = item.end_time && item.start_time && item.end_time < item.start_time ? shiftDay(item.day, 1) : item.day
    const entry: Entry = { type: 'item', item, ride: group?.leg && rideFlight ? { group, flight: rideFlight, end: group.leg, place: ridePlace(items, rideFlight, group.leg, group) } : undefined, key: item.id, day: item.day, at: sortKey(item), starts,
      ends: item.kind === 'lodging' ? undefined : instant(over, item.end_time) ?? (starts && isRide(item) ? starts + (item.travel_minutes ?? 0) * MIN : undefined) }
    if (item.kind === 'lodging' && item.bags_time) {
      const at = sortKey({ start_time: item.bags_time, position: 0 })
      entries.push({ type: 'bags', item, key: `${item.id}-bags`, day: item.day, at, starts: instant(item.day, item.bags_time) })
      // Without a time, check-in still comes after the bags.
      if (!item.start_time) entry.at = Math.max(entry.at, at + 0.5)
    }
    if (item.after_item_id && !item.start_time) following.push({ entry, after: item.after_item_id })
    else entries.push(entry)
    if (item.kind === 'lodging' && item.end_day && item.end_day > item.day) entries.push({ type: 'checkout', item, key: `${item.id}-out`, day: item.end_day,
      at: item.end_time ? sortKey({ start_time: item.end_time, position: 0 }) : CHECKOUT, starts: instant(item.end_day, item.end_time) })
  }

  const changing = layovers(flights)
  for (const l of changing) {
    const { day, at } = lands(l.from)
    entries.push({ type: 'layover', ...l, key: `${l.from.item_id}-layover`, day, at: at + 0.5 })
  }
  for (const flight of flights) {
    if (items.find((i) => i.id === flight.item_id)?.plan !== 'A') continue
    for (const end of ['to_airport', 'from_airport'] as const) {
      if (changing.some((l) => (end === 'to_airport' ? l.to : l.from) === flight)) continue
      const group = groups.find((g) => g.flight_item_id === flight.item_id && g.leg === end)
      if (!canEdit || group?.chosen_item_id) continue
      const { day, at } = curb(flight, end, group)
      entries.push({ type: 'ride', flight, end, group, key: `${flight.item_id}-${end}`, day, at: at - 0.5 })
    }
  }

  entries.sort((a, b) => a.day.localeCompare(b.day) || (a.at === b.at ? 0 : a.at - b.at))
  // Behind the event each one follows, or behind the backup that took its place that day.
  for (const { entry, after } of following) {
    const group = items.find((i) => i.id === after)?.option_group_id
    const about = (e: Entry) => e.day !== entry.day ? undefined : e.type === 'item' || e.type === 'checkout' ? e.item : e.type === 'land' ? { id: e.flight.item_id, option_group_id: null } : undefined
    let to = entries.findIndex((e) => about(e)?.id === after)
    if (to < 0 && group) to = entries.findIndex((e) => about(e)?.option_group_id === group)
    if (to >= 0) entry.at = entries[to]!.at
    else to = entries.filter((e) => e.day < entry.day || (e.day === entry.day && e.at <= entry.at)).length - 1
    while (entries[to + 1]?.day === entry.day && following.some((f) => f.entry === entries[to + 1])) to++
    entries.splice(to + 1, 0, entry)
  }

  const all = [...new Set([...days, ...entries.map((e) => e.day), ...items.flatMap((i) => i.day ?? [])])].sort()
  return all.map((day) => ({
    day,
    entries: entries.filter((e) => e.day === day),
    planB: items.filter((i) => i.day === day && i.plan === 'B').sort((a, b) => (sortKey(a) === sortKey(b) ? 0 : sortKey(a) - sortKey(b))),
    stay: stayOn(items, day), woke: stayOn(items, shiftDay(day, -1)),
  }))
}

// A picked or suggested ride keeps its length in travel_minutes, since it is the travel.
export const isRide = (i: Item) => i.kind === 'transport' && Boolean(i.option_group_id && i.travel_mode)

// A walk, train or taxi that is an entry of its own, such as "Walk back to the hotel".
export const isTravel = (i: Item) => i.kind === 'transport' && Boolean(i.travel_mode) && !i.option_group_id

// How you reach an event, when that is saved on the event itself. It shows as a row above it.
export const hasLeg = (entries: Entry[], n: number) => {
  const [e, before] = [entries[n]!, entries[n - 1]]
  return e.type === 'item' && !e.flight && !e.ride && Boolean(e.item.travel_mode) && e.item.kind !== 'note' && !isTravel(e.item)
    && !(before?.type === 'item' && isTravel(before.item))
}

// What one stop is reached from: the row above it, and the last stop with a place. The day
// starts where you slept, unless you land somewhere first.
export function wayTo(d: Day, key: string): { prev?: Item; from?: Item } {
  const placed = (i: Item) => routeStops([exit(i)]).length > 0
  const b = d.planB.findIndex((i) => i.id === key)
  const spare = d.planB[b]
  const before = d.planB.slice(0, Math.max(b, 0)).filter((i) => i.fork_id === spare!.fork_id)
  if (spare && (before.length || !spare.fork_id)) return { prev: before.at(-1), from: before.filter(placed).map(exit).at(-1) }
  let prev: Item | undefined
  let from = d.woke && placed(d.woke) ? d.woke : undefined
  for (const e of d.entries) {
    // The first event of a waiting plan is reached from where the plans split.
    if (e.key === key || (spare && (e.type === 'item' && e.item.fork_id === spare.fork_id || e.at > sortKey(spare)))) break
    if (e.type === 'item' && !e.flight) { prev = e.item; if (placed(e.item)) from = exit(e.item) }
    else if (e.type === 'bags') { if (placed(e.item)) from = e.item }
    else if (e.type === 'item' || e.type === 'land') { prev = undefined; from = undefined }
  }
  return { prev, from }
}

// One event with everything its sheet needs.
export type Event = { item: Item; flight?: Flight; ride?: Ride; layover?: { from: Flight; minutes: number }; way: { prev?: Item; from?: Item } }
export function findEvent(days: Day[], id: string): Event | undefined {
  for (const d of days) {
    const way = () => wayTo(d, id)
    const spare = d.planB.find((i) => i.id === id)
    if (spare) return { item: spare, way: way() }
    const e = d.entries.find((x) => x.key === id)
    if (e?.type !== 'item') continue
    const layover = days.flatMap((x) => x.entries).find((x) => x.type === 'layover' && x.to.item_id === id)
    return { item: e.item, flight: e.flight, ride: e.ride, layover: layover?.type === 'layover' ? layover : undefined, way: way() }
  }
}

const HOUR = 60 * MIN
// What is happening and what comes after it. Nothing until a day before the trip.
export function nowAndNext(days: Day[], now: number): { now?: string; next?: string } {
  const timed = days.flatMap((d) => d.entries).filter((e): e is Entry & { starts: number } => e.starts !== undefined).sort((a, b) => a.starts - b.starts)
  const at = timed.filter((e) => e.starts <= now).length - 1
  const current = timed[at]
  const next = timed[at + 1]
  const until = current && (current.ends ?? current.starts + (current.type === 'item' && current.item.kind !== 'lodging' ? 3 : 1) * HOUR)
  return {
    now: until && now < until ? current.key : undefined,
    next: next && (current || next.starts - now < 24 * HOUR) ? next.key : undefined,
  }
}
