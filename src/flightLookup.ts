import type { Leg } from '../supabase/functions/flight-lookup/parse'
import { supabase } from './supabase'

export type { Leg }
type Answer = { state: 'ok'; legs: Leg[] } | { state: 'off' | 'limit' }

// Returns the flights found, or a sentence saying why there are none.
export async function lookUpFlight(trip: string, number: string, date: string): Promise<Leg[] | string> {
  const { data, error } = await supabase.functions.invoke<Answer>('flight-lookup', { body: { trip, number, date } })
  if (error || !data) return "Couldn't look that up right now."
  if (data.state === 'off') return "Flight lookup isn't set up yet."
  if (data.state !== 'ok') return 'The free lookups are used up for now.'
  return data.legs.length ? data.legs : 'No flight found with that number on that day.'
}

export const googleFlights = (from: string, to: string, date: string) => {
  const q = ['Flights', from && `from ${from}`, to && `to ${to}`, date && `on ${date}`].filter(Boolean).join(' ')
  return `https://www.google.com/travel/flights?${new URLSearchParams({ q })}`
}
