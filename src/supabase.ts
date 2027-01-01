import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

export const configured = Boolean(url && key)

// Counts changes on their way to the server, so nothing reloads the app mid-save.
let saving = 0
export const savesInProgress = () => saving
const countedFetch: typeof fetch = async (input, init) => {
  if ((init?.method ?? 'GET') === 'GET') return fetch(input, init)
  saving++
  try { return await fetch(input, init) } finally { saving-- }
}

export const supabase = createClient(
  url ?? 'http://localhost:54321',
  key ?? 'not-configured',
  { auth: { flowType: 'pkce' }, global: { fetch: countedFetch } },
)

// Whether Google is switched on in Supabase. Asked before leaving the page, because
// Supabase answers with a page of raw JSON when it is off.
export async function googleIsOn(): Promise<boolean> {
  const response = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key ?? '' } })
  if (!response.ok) throw new Error(`Sign-in settings answered ${response.status}`)
  const settings = await response.json() as { external?: { google?: boolean } }
  return settings.external?.google === true
}

export type Role = 'owner' | 'editor' | 'viewer'
export type Kind = 'activity' | 'food' | 'flight' | 'lodging' | 'transport' | 'note'
export type Status = 'idea' | 'to_book' | 'booked' | 'done'
export type TravelMode = 'walk' | 'transit' | 'taxi' | 'drive' | 'bike' | 'train' | 'ferry' | 'shuttle'
// The rows an event can have in the itinerary. `way` is how you get to it.
export type Crossed = 'event' | 'way' | 'bags' | 'checkout' | 'land' | 'layover'
export type Priority = 'must' | 'optional'
export type Trip = { id: string; title: string; start_date: string; end_date: string; home_currency: string; countries?: string[] }
export type Member = { user_id: string; role: Role; profiles: { display_name: string } | null }
// The rows of an event that a way can lead to.
export type WayPart = 'event' | 'bags' | 'checkout'
export type Item = {
  id: string; city_id: string | null; option_group_id: string | null; backup_reason?: string | null; fork_id?: string | null; fork_branch?: 'A' | 'B' | null; kind: Kind; status: Status; title: string; notes: string | null; address: string | null
  url: string | null; links?: string[]; day: string | null; plan: 'A' | 'B'
  start_time: string | null; end_time: string | null; reserved_time: string | null; position: number; updated_at: string
  // Set by the database when it is added, and never changed.
  created_by?: string | null
  cost_per_person: number | null; currency: string | null; cost_estimated: boolean
  // Set on a stay: the day you check out. end_time is then the time on that day.
  end_day?: string | null
  // Set on an extra, which has no day of its own: the day it is an idea for. Empty is any day.
  extra_day?: string | null
  // Set on a stay: when you leave your bags there before check-in, on the same day.
  bags_time?: string | null
  // How you get here from the stop before.
  travel_mode: TravelMode | null; travel_minutes: number | null; travel_note: string | null
  // What someone set for the way to each of its rows. The minutes only count from that row before
  // it, and the mode is for rows travel_mode doesn't cover.
  ways?: Partial<Record<WayPart, { from?: string; minutes?: number; mode?: TravelMode }>>
  // Set on a way to get somewhere: the event it follows.
  after_item_id?: string | null
  // The ones someone crossed off as done.
  crossed?: Crossed[]
  // Whether it can be skipped. Not whether its time can move.
  priority?: Priority | null
  // The one someone picked, from trip/eventIcons.ts. Empty is its kind's own.
  icon?: string | null
  // The place's own name, set when the title is something else.
  place_name?: string | null
  // From a chosen place or a pasted link. Clear both when the address is retyped.
  lat?: number | null; lng?: number | null
  // The places inside it, in the order you go. Not a column: view.ts puts them here.
  places?: ItemPlace[]
}
export type ItemPlace = { id: string; item_id: string; title: string; address: string | null; lat: number | null; lng: number | null; position: number }
// Options for one slot. With a flight, they are the rides for one end of it.
export type OptionGroup = {
  id: string; title: string; day: string | null; start_time: string | null; chosen_item_id: string | null
  flight_item_id?: string | null; leg?: 'to_airport' | 'from_airport' | null; buffer_minutes?: number | null
  // Where a ride starts or ends, when it isn't that day's stay.
  place_title?: string | null; place_address?: string | null; place_lat?: number | null; place_lng?: number | null
}
export type Flight = {
  item_id: string; trip_id: string; flight_number: string; from_airport: string; to_airport: string
  departs_at: string; arrives_at: string; from_time_zone: string; to_time_zone: string
  from_terminal: string | null; to_terminal: string | null; live_status: string | null; status_checked_at: string | null
  expected_departs_at: string | null; expected_arrives_at: string | null
}
