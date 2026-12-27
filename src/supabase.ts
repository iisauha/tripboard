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
export type Trip = { id: string; title: string; start_date: string; end_date: string }
export type Member = { user_id: string; role: Role; profiles: { display_name: string } | null }
