import { supabase, type Item } from '../supabase'
import { clock } from '../time'
import { isHeld } from './backups'

// Why leaving these events needs a warning, or nothing if none of them is booked.
export async function heldWhy(events: Item[], trip: string) {
  const sure = events.find(isHeld)
  if (sure) return `${sure.title} is booked${sure.reserved_time ? ` for ${clock(sure.reserved_time)}` : ''}.`
  const { data, error } = await supabase.rpc('trip_reservations', { p_trip: trip })
  if (error) return `Couldn't check for bookings.`
  const kept = events.find((i) => (data as { item_id: string }[]).some((b) => b.item_id === i.id))
  return kept ? `${kept.title} has a booking.` : ''
}
