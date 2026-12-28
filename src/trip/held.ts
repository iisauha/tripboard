import { supabase, type Item } from '../supabase'
import { clock } from '../time'
import { isHeld } from './backups'
import type { TripView } from './view'

// Why leaving these events needs a warning, or nothing. Tickets are kept as
// files, and older bookings are still stored.
export async function heldWhy(events: Item[], { trip, documents }: TripView) {
  const sure = events.find(isHeld)
  if (sure) return `${sure.title} is booked${sure.reserved_time ? ` for ${clock(sure.reserved_time)}` : ''}.`
  const { data, error } = await supabase.rpc('trip_reservations', { p_trip: trip.id })
  if (error) return `Couldn't check for bookings.`
  const kept = events.find((i) => (data as { item_id: string }[]).some((b) => b.item_id === i.id))
  if (kept) return `${kept.title} has a booking.`
  const filed = events.find((i) => documents.rows?.some((d) => d.item_id === i.id && d.kind === 'file'))
  return filed ? `${filed.title} has a file attached, maybe a ticket.` : ''
}
