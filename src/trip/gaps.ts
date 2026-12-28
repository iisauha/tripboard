import { airport } from '../airports.ts'
import { legEstimate, routeStops } from '../maps/routes.ts'
import type { Flight, Item, Kind, OptionGroup, TravelMode } from '../supabase'
import { clock, shortDay } from '../time.ts'
import { shortBy } from './order.ts'
import { curb, departs, isRide, isTravel, layovers, lands, rideStart, shiftDay, type Day, type End } from './schedule.ts'

// Things between the plans that are easy to forget, worked out from the trip itself.
// What airlines and hotels do is only typical, so the wording has to say so.
export type NewItem = { kind: Kind; title: string; day: string; start_time?: string; notes?: string }
export type Hint = {
  id: string; day: string; icon: Kind | 'bag' | 'phone' | 'walk'; title: string; detail: string
  // One tap does it: add a plan, or change one that exists.
  add?: NewItem
  change?: { item: Item; to: { day?: string; start_time?: string; travel_mode?: TravelMode; travel_minutes?: number } }
  // Or it takes a look first.
  open?: Item
  ride?: { flight: Flight; end: End }
  // How to get to this event.
  travel?: Item
}

const BAGS = /\b(bags?|baggage|luggage|suitcases?)\b/i
const toTime = (at: number) => `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(Math.floor(at % 60)).padStart(2, '0')}`
const span = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`)

export function findGaps({ days, tripDays, items, flights, groups }: {
  days: Day[]; tripDays: string[]; items: Item[]; flights: Flight[]; groups: OptionGroup[]
}): Hint[] {
  const hints: Hint[] = []
  const planned = items.filter((i) => i.plan === 'A' && i.day)
  const onDay = (day: string) => planned.filter((i) => i.day === day)
  const flightsA = flights.filter((f) => planned.some((i) => i.id === f.item_id))
  const stays = planned.filter((i) => i.kind === 'lodging')
  const changing = layovers(flightsA)

  for (const f of flightsA) {
    const out = departs(f)
    const connecting = changing.some((l) => l.to === f)
    if (!connecting && !planned.some((i) => i.kind !== 'lodging' && /check.?in/i.test(i.title) && i.day! >= shiftDay(out.day, -3) && i.day! <= out.day)) {
      const day = shiftDay(out.day, -1)
      hints.push({ id: `checkin:${f.item_id}`, day: tripDays.includes(day) ? day : out.day, icon: 'phone', title: `Check in online for ${f.flight_number}`,
        detail: `Often opens 24 hours before, so ${shortDay(day)} at ${clock(out.time)}. Your airline may differ.`,
        add: { kind: 'note', title: `Check in online for ${f.flight_number}`, day, start_time: out.time, notes: 'Usual time is 24 hours before departure. Check with your airline.' } })
    }
    for (const end of ['to_airport', 'from_airport'] as const) {
      const group = groups.find((g) => g.flight_item_id === f.item_id && g.leg === end)
      const ride = group && planned.find((i) => i.id === group.chosen_item_id)
      if (!ride) continue
      const want = rideStart(f, end, ride.travel_minutes ?? 0, group)
      if (ride.day !== want.day || ride.start_time?.slice(0, 5) !== want.time) hints.push({
        id: `ride:${ride.id}:${want.day}T${want.time}`, day: ride.day!, icon: 'transport', title: `${ride.title} doesn't match the flight`,
        detail: `By the flight's times it would start at ${clock(want.time)}${want.day === ride.day ? '' : ` on ${shortDay(want.day)}`}.`,
        change: { item: ride, to: { day: want.day, start_time: want.time } } })
    }
    const next = flightsA.find((g) => Date.parse(g.departs_at) > Date.parse(f.arrives_at) && Date.parse(g.departs_at) - Date.parse(f.arrives_at) < 24 * 3_600_000)
    const [here, there] = [airport(f.to_airport)?.city, next && airport(next.from_airport)?.city]
    if (next && f.to_airport !== next.from_airport && here && here === there) hints.push({
      id: `airports:${f.item_id}:${next.item_id}`, day: lands(f).day, icon: 'transport', title: `Change airports in ${here}`,
      detail: `You land at ${f.to_airport} but leave from ${next.from_airport}. Allow time to collect bags and cross the city.`, ride: { flight: next, end: 'to_airport' } })

    // Landing long before the room is ready.
    if (changing.some((l) => l.from === f)) continue
    const free = curb(f, 'from_airport', groups.find((g) => g.flight_item_id === f.item_id && g.leg === 'from_airport'))
    const hotel = stays.find((s) => s.day === free.day)
    if (hotel && !onDay(free.day).some((i) => BAGS.test(`${i.title} ${i.notes ?? ''}`))) {
      const checkIn = hotel.start_time ? Number(hotel.start_time.slice(0, 2)) * 60 + Number(hotel.start_time.slice(3, 5)) : undefined
      if (checkIn === undefined ? free.at < 14 * 60 : checkIn - free.at >= 120) hints.push({
        id: `bags-in:${hotel.id}`, day: free.day, icon: 'bag', title: 'Somewhere for your bags before check-in',
        detail: `You're out of the airport around ${clock(free.time)}. Ask ${hotel.title} if they hold bags; many do.`,
        add: { kind: 'note', title: `Drop bags at ${hotel.title}`, day: free.day, start_time: toTime(Math.min(free.at + 45, 1439)) } })
    }
  }

  for (const s of stays) {
    if (!s.end_day) {
      hints.push({ id: `checkout:${s.id}`, day: s.day!, icon: 'lodging', title: `When do you check out of ${s.title}?`, detail: 'Add the day, so your nights and bags add up.', open: s })
      continue
    }
    // Hours to fill after check-out.
    const outAt = s.end_time ? Number(s.end_time.slice(0, 2)) * 60 + Number(s.end_time.slice(3, 5)) : 11 * 60
    const day = days.find((d) => d.day === s.end_day)
    const nextStay = stays.find((x) => x !== s && x.day === s.end_day)
    const later = day?.entries.filter((e) => Number.isFinite(e.at) && e.at >= outAt + 120 && e.type === 'item' && e.item !== nextStay && !e.flight && !isRide(e.item) && !isTravel(e.item)) ?? []
    if (later.length && !onDay(s.end_day).some((i) => BAGS.test(`${i.title} ${i.notes ?? ''}`))) hints.push({
      id: `bags-out:${s.id}`, day: s.end_day, icon: 'bag', title: 'Somewhere for your bags after check-out',
      detail: `You still have plans that day. Ask ${s.title} if they hold bags, or look for a locker.`,
      add: { kind: 'note', title: `Leave bags at ${s.title}`, day: s.end_day, start_time: toTime(outAt) } })
    // Moving on to another place to sleep.
    if (nextStay) {
      const far = legEstimate(s, nextStay)
      const moving = onDay(s.end_day).some((i) => i.kind === 'transport' || i.kind === 'flight') || Boolean(nextStay.travel_mode)
      if (!moving && (!far || far.km > 20)) hints.push({ id: `move:${s.id}:${nextStay.id}`, day: s.end_day, icon: 'transport',
        title: `Getting to ${nextStay.title}`, detail: `Nothing is planned between ${s.title} and ${nextStay.title}.`,
        add: { kind: 'transport', title: `Travel to ${nextStay.title}`, day: s.end_day, start_time: toTime(outAt) } })
    }
  }

  // Nights with nowhere to sleep. Only once some stay is in, or every night would nag.
  if (stays.length && stays.every((s) => s.end_day)) {
    const flying = (night: string) => flightsA.some((f) => departs(f).day <= night && lands(f).day > night)
    const gone = flightsA.length ? departs(flightsA.reduce((a, b) => (a.departs_at > b.departs_at ? a : b))).day : ''
    const open = tripDays.slice(0, -1).filter((n) => !days.find((d) => d.day === n)?.stay && !flying(n) && n !== gone)
    // Nights in a row are one reminder.
    for (let i = 0; i < open.length;) {
      let to = i
      while (open[to + 1] === shiftDay(open[to]!, 1)) to++
      const many = to - i + 1
      hints.push({ id: `night:${open[i]}:${many}`, day: open[i]!, icon: 'lodging', title: many === 1 ? 'Nowhere to stay this night' : `Nowhere to stay for ${many} nights`,
        detail: many === 1 ? 'No stay covers it yet.' : `From ${shortDay(open[i]!)} until ${shortDay(shiftDay(open[to]!, 1))}.`,
        add: { kind: 'lodging', title: 'Find a place to stay', day: open[i]! } })
      i = to + 1
    }
  }

  // Too little time, or none at all, to get from one stop to the next.
  for (const { day, entries } of days) {
    const stops = entries.flatMap((e) => (e.type === 'item' && !e.flight && !isRide(e.item) && e.item.kind !== 'note' ? [e.item] : []))
    stops.forEach((item, n) => {
      const prev = stops[n - 1]
      // A walk or train of its own already says how to get on.
      if (!prev || isTravel(prev) || isTravel(item) || routeStops([prev, item]).length < 2) return
      const id = `travel:${prev.id}:${item.id}`
      const short = shortBy(prev, item)
      if (short) return void hints.push({ id: `${id}:${item.travel_minutes}`, day, icon: 'walk', title: `Tight: ${prev.title} to ${item.title}`,
        detail: `It takes ${span(item.travel_minutes!)} and you have ${span(item.travel_minutes! - short)}.`, open: item })
      if (item.travel_mode || item.travel_minutes) return
      const walk = legEstimate(prev, item)?.walkMinutes
      if (walk !== undefined && walk < 5) return
      const easy = walk !== undefined && walk <= 45
      // The line already shows a walking estimate, so only speak up when it doesn't fit.
      const gap = easy ? shortBy(prev, { ...item, travel_minutes: walk }) : 0
      if (easy && !gap) return
      hints.push({ id, day, icon: 'walk', title: `${easy ? 'Tight: ' : ''}${prev.title} to ${item.title}`,
        detail: easy ? `Walking is about ${span(walk)}, estimated from the distance, and you have ${span(walk - gap)}.` : 'Too far for a short walk, or not on the map. Pick how you get there.',
        ...(easy ? { change: { item, to: { travel_mode: 'walk', travel_minutes: walk } } } : { travel: item }) })
    })
  }
  return hints
}
