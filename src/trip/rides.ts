import { supabase, type Flight, type Item, type OptionGroup, type TravelMode } from '../supabase'
import { airportSpots } from '../maps/airportSpots'
import { travelMinutes } from '../maps/routes'
import { bufferOf, rideAirport, rideStart, type End, type Place } from './schedule'
import { modeName, travelTitle } from './modes'
import type { TripView } from './view'

// Saving the way to or from one flight's airport. Its options share an option group.
export type RideOf = { view: TripView; flight: Flight; end: End; group?: OptionGroup }

export async function ensureGroup({ view, flight, end, group }: RideOf, more: Partial<OptionGroup> = {}) {
  if (group) return { id: group.id, error: Object.keys(more).length ? (await supabase.from('option_groups').update(more).eq('id', group.id)).error : null }
  const id = crypto.randomUUID()
  const code = rideAirport(flight, end)
  const { error } = await supabase.from('option_groups').insert({
    id, trip_id: view.trip.id, title: end === 'to_airport' ? `Getting to ${code}` : `Getting from ${code}`, flight_item_id: flight.item_id, leg: end, buffer_minutes: bufferOf(flight, end), ...more,
  })
  return { id, error }
}

// About how long it takes, or null while nobody knows where one end is.
export function rideGuess(flight: Flight, end: End, place: Place | undefined, mode: TravelMode) {
  const code = rideAirport(flight, end)
  const [lat, lng] = airportSpots[code.toUpperCase()] ?? []
  return place ? travelMinutes({ title: code, address: null, lat, lng }, place, mode) : null
}

// Its start follows from its length and the flight.
export async function pickRide({ flight, end, group }: RideOf, id: string, item: Pick<Item, 'id' | 'travel_minutes'>, buffer = bufferOf(flight, end, group)) {
  const start = rideStart(flight, end, item.travel_minutes ?? 0, { buffer_minutes: buffer } as OptionGroup)
  const moved = await supabase.from('option_groups').update({ day: start.day, start_time: start.time, buffer_minutes: buffer }).eq('id', id)
  return moved.error ? moved : supabase.rpc('choose_option', { p_group: id, p_item: item.id })
}

// Where it sits on the map: the place it arrives at.
const arrives = ({ flight, end }: RideOf, p: Place | undefined) => end === 'to_airport' ? { address: `${rideAirport(flight, end)} airport` }
  : { address: p?.address ?? null, lat: p?.lat ?? null, lng: p?.lng ?? null }

// Changing the length moves the start of a ride to the airport.
export async function setLength(ride: RideOf, id: string, item: Pick<Item, 'id'>, minutes: number) {
  const saved = await supabase.from('items').update({ travel_minutes: minutes }).eq('id', item.id)
  return saved.error ? saved : pickRide(ride, id, { id: item.id, travel_minutes: minutes })
}

export async function addRide({ mode, place, minutes, ...ride }: RideOf & { mode: TravelMode; place?: Place; minutes?: number | null }) {
  const made = await ensureGroup(ride)
  if (made.error) return made
  const id = crypto.randomUUID()
  const code = rideAirport(ride.flight, ride.end)
  const travel_minutes = minutes ?? rideGuess(ride.flight, ride.end, place, mode)
  const added = await supabase.from('items').insert({
    id, trip_id: ride.view.trip.id, kind: 'transport', option_group_id: made.id, travel_mode: mode, travel_minutes, ...arrives(ride, place),
    title: ride.end === 'to_airport' ? travelTitle(mode, code) : `${modeName(mode)} from ${code}`,
  })
  return added.error ? added : pickRide(ride, made.id, { id, travel_minutes })
}

// Null goes back to that day's stay.
export async function saveRidePlace(ride: RideOf, p: Place | null, usual?: Place) {
  const made = await ensureGroup(ride, { place_title: p?.title.slice(0, 200) ?? null, place_address: p?.address?.slice(0, 300) || null, place_lat: p?.lat ?? null, place_lng: p?.lng ?? null })
  if (made.error) return made
  // The old lengths were for the old place.
  const place = p ?? usual
  const options = ride.view.items.filter((i) => i.option_group_id === made.id)
  for (const i of options) {
    const { error } = await supabase.from('items').update({ ...(ride.end === 'from_airport' ? arrives(ride, place) : {}), travel_minutes: i.travel_mode && rideGuess(ride.flight, ride.end, place, i.travel_mode) }).eq('id', i.id)
    if (error) return { error }
  }
  const chosen = options.find((i) => i.id === ride.group?.chosen_item_id)
  return chosen?.travel_mode ? pickRide(ride, made.id, { id: chosen.id, travel_minutes: rideGuess(ride.flight, ride.end, place, chosen.travel_mode) }) : made
}
