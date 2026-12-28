import { airportSpots } from '../maps/airportSpots.ts'
import { travelMinutes } from '../maps/routes.ts'
import type { Flight, Item, OptionGroup, TravelMode } from '../supabase'
import { clock } from '../time.ts'
import type { Hint } from './gaps.ts'
import { curb, layovers, departs, lands, rideAirport, ridePlace, shiftDay, type Day, type Place } from './schedule.ts'

// When to wake up on a day with a check-out or a flight. The app can't set a phone's alarm,
// so it is a reminder for the evening before.
export type Alarm = { day: string; minutes_before: number }
const READY = 60 // To get up and out. A guess, and people can change it.
const NOON = 12 * 60
const LATE = 2 * 60 // Before this nobody has gone to bed yet.
const DAY = 24 * 60
export const MOST = 12 * 60

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
export const toTime = (at: number) => { const m = (at + DAY) % DAY; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` }
export const span = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`)
// How long before `first` a picked time is, or undefined when it comes after it.
export const before = (first: number, time: string) => { const m = (first - minutes(time) + DAY) % DAY; return m <= MOST ? m : undefined }

// The first thing you have to be ready for, and how to say it.
type First = { at: number; what: string }

const guess = (f: Flight, place: Place | undefined, mode: TravelMode) => {
  const [lat, lng] = airportSpots[f.from_airport.toUpperCase()] ?? []
  return place ? travelMinutes({ title: f.from_airport, address: null, lat, lng }, place, mode) : null
}

export function findAlarms({ days, tripDays, items, flights, groups, alarms }: {
  days: Day[]; tripDays: string[]; items: Item[]; flights: Flight[]; groups: OptionGroup[]; alarms: Alarm[]
}): Hint[] {
  const flightsA = flights.filter((f) => items.some((i) => i.id === f.item_id && i.plan === 'A' && i.day))
  const changing = layovers(flightsA)
  return days.flatMap(({ day, entries }) => {
    const eve = shiftDay(day, -1)
    const leaving = flightsA.filter((f) => !changing.some((l) => l.to === f) && curb(f, 'to_airport', groupOf(groups, f)).day === day)
    if (!leaving.length && !entries.some((e) => e.type === 'checkout')) return []
    // Asleep on a plane.
    if (flightsA.some((f) => departs(f).day <= eve && lands(f).day >= day)) return []

    const firsts: First[] = []
    // To the airport, picked or not. Without a length it is counted from the distance.
    const ride = (f: Flight, due: number, mode: TravelMode, place?: Place) => {
      const way = guess(f, place, mode)
      const code = rideAirport(f, 'to_airport')
      firsts.push(way === null ? { at: due, what: `you should be at ${code} at ${clock(toTime(due))}, not counting the way there` }
        : { at: due - way, what: `you leave for ${code} around ${clock(toTime(due - way))}, a guess from the distance` })
    }
    for (const e of entries) {
      if (e.type === 'checkout' && e.item.end_time) firsts.push({ at: minutes(e.item.end_time), what: `you check out at ${clock(e.item.end_time)}` })
      if (e.type !== 'item' || e.flight || e.item.kind === 'lodging' || !e.item.start_time) continue
      const { item: i, ride: r } = e
      const at = minutes(i.start_time!)
      if (r?.end === 'to_airport') {
        if (i.travel_minutes === null) ride(r.flight, at, i.travel_mode ?? 'taxi', r.place)
        else firsts.push({ at, what: `you leave for ${rideAirport(r.flight, r.end)} at ${clock(i.start_time)}` })
      } else if (i.travel_mode && i.travel_minutes && i.kind !== 'transport') firsts.push({ at: at - i.travel_minutes, what: `you leave for ${i.title} at ${clock(toTime(at - i.travel_minutes))}` })
      else firsts.push({ at, what: `${i.title} at ${clock(i.start_time)}` })
    }
    for (const f of leaving) {
      const group = groupOf(groups, f)
      if (!group?.chosen_item_id) ride(f, curb(f, 'to_airport', group).at, 'taxi', ridePlace(items, f, 'to_airport', group))
    }
    const first = firsts.sort((a, b) => a.at - b.at)[0]
    if (!first || first.at < LATE || first.at > NOON) return []

    // Five-minute steps, unless someone picked a time.
    const lead = alarms.find((a) => a.day === day)?.minutes_before ?? READY + first.at % 5
    const time = toTime(first.at - lead)
    const known = tripDays.includes(eve)
    return [{
      // With the time in it, so a reminder that was done comes back when the plans move.
      id: `alarm:${day}T${time}`, day: known ? eve : day, icon: 'bell' as const, title: `Set alarm for ${clock(time)}`,
      detail: `${lead ? `${span(lead)} before` : 'Right when'} ${first.what}. Set it on your phone${known ? '' : ' the night before'}.`,
      alarm: { day, first: first.at, time },
    }]
  })
}
const groupOf = (groups: OptionGroup[], f: Flight) => groups.find((g) => g.flight_item_id === f.item_id && g.leg === 'to_airport')
