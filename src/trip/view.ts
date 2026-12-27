import { useCallback, useEffect, useMemo, useState } from 'react'
import { daysBetween, today } from '../time'
import { supabase, TRIP_FIELDS, type Flight, type Item, type Kind, type Member, type Role, type Trip } from '../supabase'

// Sheets that can slide up over the trip. Add a line here and one in Sheets.tsx.
export type Open =
  | { sheet: 'item'; kind: Kind; item?: Item }
  | { sheet: 'flight' }
  | { sheet: 'people' }

export type TripData = { trip: Trip; members: Member[]; items: Item[]; flights: Flight[] }

// Everything a card on the trip page can use. Every card takes just this.
export type TripView = TripData & {
  userId: string
  role: Role | undefined
  canEdit: boolean
  days: string[]
  day: string
  pickDay: (day: string) => void
  open: (sheet: Open) => void
  reload: () => void
}

const LIVE_TABLES = ['items', 'flights', 'trip_members']

// undefined while loading, null when there is no access.
export function useTripData(id: string | undefined) {
  const [data, setData] = useState<TripData | null>()
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    const [t, m, i, f] = await Promise.all([
      supabase.from('trips').select(TRIP_FIELDS).eq('id', id).maybeSingle<Trip>(),
      supabase.from('trip_members').select('user_id, role, profiles(display_name)').eq('trip_id', id).order('joined_at').overrideTypes<Member[], { merge: false }>(),
      supabase.from('items').select('id, kind, status, title, notes, address, url, day, start_time, plan, cost_per_person, currency')
        .eq('trip_id', id).order('start_time', { nullsFirst: false }).order('position').order('created_at').overrideTypes<Item[], { merge: false }>(),
      supabase.from('flights').select('item_id, flight_number, from_airport, to_airport, departs_at, arrives_at, from_time_zone, to_time_zone')
        .eq('trip_id', id).order('departs_at').overrideTypes<Flight[], { merge: false }>(),
    ])
    if (t.error || m.error || i.error || f.error) return setFailed(true)
    setFailed(false)
    setData(t.data && { trip: t.data, members: m.data, items: i.data, flights: f.data })
  }, [id])

  useEffect(() => {
    void load()
    let timer: number | undefined
    const refresh = () => { window.clearTimeout(timer); timer = window.setTimeout(() => void load(), 250) }
    const channel = supabase.channel(`trip:${id}`)
    for (const table of LIVE_TABLES) {
      const base = { schema: 'public', table }
      channel.on('postgres_changes', { ...base, event: 'INSERT', filter: `trip_id=eq.${id}` }, refresh)
      channel.on('postgres_changes', { ...base, event: 'UPDATE', filter: `trip_id=eq.${id}` }, refresh)
      channel.on('postgres_changes', { ...base, event: 'DELETE' }, refresh)
    }
    channel.subscribe()
    return () => { window.clearTimeout(timer); void supabase.removeChannel(channel) }
  }, [id, load])

  return { data, failed, load }
}

export function useDays(trip: Trip | undefined) {
  const [picked, pickDay] = useState('')
  const start = trip?.start_date
  const end = trip?.end_date
  const days = useMemo(() => start && end ? daysBetween(start, end) : [], [start, end])
  const day = days.includes(picked) ? picked : days.includes(today()) ? today() : days[0] ?? ''
  return { days, day, pickDay }
}
