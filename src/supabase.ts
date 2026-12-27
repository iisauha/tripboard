import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined

export const configured = Boolean(url && key)

export const supabase = createClient(
  url ?? 'http://localhost:54321',
  key ?? 'not-configured',
  { auth: { flowType: 'pkce' } },
)

export type Role = 'owner' | 'editor' | 'viewer'
export type Kind = 'activity' | 'food' | 'flight' | 'lodging' | 'transport' | 'note'
export type Status = 'idea' | 'to_book' | 'booked' | 'done'
export type Trip = { id: string; title: string; start_date: string; end_date: string; home_currency: string }
export type Member = { user_id: string; role: Role; profiles: { display_name: string } | null }
export type Item = {
  id: string; kind: Kind; status: Status; title: string; notes: string | null; address: string | null
  url: string | null; day: string | null; start_time: string | null; plan: 'A' | 'B'
  cost_per_person: number | null; currency: string | null
}
export type Flight = {
  item_id: string; trip_id: string; flight_number: string; from_airport: string; to_airport: string
  departs_at: string; arrives_at: string; from_time_zone: string; to_time_zone: string
  from_terminal: string | null; to_terminal: string | null; live_status: string | null; status_checked_at: string | null
  expected_departs_at: string | null; expected_arrives_at: string | null
}
export const TRIP_FIELDS = 'id, title, start_date, end_date, home_currency'
