import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { daysBetween, today } from '../time'
import type { Documents } from '../tools/DocumentsCard'
import { inOrder, type City } from '../places/cities'
import { forgetTrip, savedTrip, updateSaved } from '../tools/offline'
import type { useRows } from '../tools/live'
import type { Fork } from './forks'
import { inOrder as placesInOrder } from './inside.ts'
import type { Stop } from '../maps/routes'
import { supabase, type Flight, type Item, type ItemPlace, type Kind, type Member, type Role, type Trip, type WayPart } from '../supabase'

// The plan something new is added to, on a day with a fork in it.
export type InFork = { fork_id: string; fork_branch: 'A' | 'B' }

// Sheets that can slide up over the trip. Add a line here and one in Sheets.tsx.
export type Open =
  // `extra` adds an idea for that day, off the itinerary.
  | { sheet: 'add'; fork?: InFork; extra?: string }
  | { sheet: 'item'; kind: Kind; item?: Item; fork?: InFork; extra?: string }
  // Any event, whether or not it has a day.
  | { sheet: 'event'; id: string }
  // A new way to get somewhere, a saved one, or how to reach an event or another of its
  // rows. `from` is where it starts, when the day already says.
  | { sheet: 'travel'; item?: Item; to?: Item; part?: WayPart; from?: Stop }
  // Both plans for part of a day.
  | { sheet: 'fork'; id: string }
  | { sheet: 'flight' }
  | { sheet: 'people' }
  | { sheet: 'trip' }
  | { sheet: 'places' }

export type TripData = { trip: Trip; members: Member[]; items: Item[]; flights: Flight[]; cover: string | null; cities: City[]; crossedDays: string[] }

// Everything a card on the trip page can use. Every card takes just this.
export type TripView = TripData & {
  userId: string
  role: Role | undefined
  canEdit: boolean
  documents: Documents
  forks: ReturnType<typeof useRows<Fork>>
  days: string[]
  day: string
  pickDay: (day: string) => void
  open: (sheet: Open) => void
  reload: () => Promise<void>
}

const LIVE_TABLES = ['items', 'flights', 'trip_members', 'trip_cities', 'crossed_days', 'item_places']

// undefined while loading, null when there is no access.
export function useTripData(id: string | undefined) {
  const [data, setData] = useState<TripData | null>()
  const [failed, setFailed] = useState(false)
  // Set while showing the copy kept on this device instead of the live trip.
  const [savedAt, setSavedAt] = useState<string>()
  const live = useRef(false)

  const load = useCallback(async () => {
    const showCopy = async () => {
      const copy = id ? await savedTrip(id) : undefined
      if (copy) { live.current = false; setData({ ...copy.data, cities: copy.data.cities ?? [], crossedDays: copy.data.crossedDays ?? [] }); setSavedAt(copy.savedAt) }
      return Boolean(copy)
    }
    if (!navigator.onLine && await showCopy()) return
    const [t, m, i, f, c, p, x, inside] = await Promise.all([
      supabase.from('trips').select('*').eq('id', id).maybeSingle<Trip>(),
      supabase.from('trip_members').select('user_id, role, profiles(display_name)').eq('trip_id', id).order('joined_at').overrideTypes<Member[], { merge: false }>(),
      supabase.from('items').select('*').eq('trip_id', id).order('created_at').overrideTypes<Item[], { merge: false }>(),
      // Every column, so the page still loads if the app goes live before a new column does.
      supabase.from('flights').select('*')
        .eq('trip_id', id).order('departs_at').overrideTypes<Flight[], { merge: false }>(),
      supabase.from('trip_covers').select('image').eq('trip_id', id).maybeSingle<{ image: string }>(),
      supabase.from('trip_cities').select('*').eq('trip_id', id).overrideTypes<City[], { merge: false }>(),
      supabase.from('crossed_days').select('day').eq('trip_id', id).overrideTypes<{ day: string }[], { merge: false }>(),
      supabase.from('item_places').select('*').eq('trip_id', id).overrideTypes<ItemPlace[], { merge: false }>(),
    ])
    // A missing cover photo, destination, crossed off day or place inside an event is not worth failing the page for.
    if (t.error || m.error || i.error || f.error) {
      // Keep showing live data through a hiccup. Fall back to the copy only without any.
      if (live.current || !await showCopy()) setFailed(true)
      return
    }
    setFailed(false)
    setSavedAt(undefined)
    live.current = true
    const held = new Map<string, ItemPlace[]>()
    for (const p of placesInOrder(inside.data ?? [])) held.set(p.item_id, [...(held.get(p.item_id) ?? []), p])
    const next = t.data && { trip: t.data, members: m.data, items: i.data.map((e) => (held.has(e.id) ? { ...e, places: held.get(e.id) } : e)), flights: f.data, cover: c.data?.image ?? null, cities: inOrder(p.data ?? []), crossedDays: (x.data ?? []).map((d) => d.day) }
    setData(next)
    if (next) void updateSaved(next)
    else if (id) void forgetTrip(id) // no longer a member, or the trip was deleted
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
    window.addEventListener('online', refresh)
    return () => { window.removeEventListener('online', refresh); window.clearTimeout(timer); void supabase.removeChannel(channel) }
  }, [id, load])

  // While on the copy, keep trying for the live trip.
  useEffect(() => {
    if (!savedAt) return
    const timer = window.setInterval(() => { if (navigator.onLine) void load() }, 20_000)
    return () => window.clearInterval(timer)
  }, [savedAt, load])

  return { data, failed, savedAt, load }
}

export function useDays(trip: Trip | undefined) {
  const [picked, pickDay] = useState('')
  const start = trip?.start_date
  const end = trip?.end_date
  const days = useMemo(() => start && end ? daysBetween(start, end) : [], [start, end])
  const day = days.includes(picked) ? picked : days.includes(today()) ? today() : days[0] ?? ''
  return { days, day, pickDay }
}
