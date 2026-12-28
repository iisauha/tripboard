import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../supabase'
import type { TripView } from '../trip/view'

// One trip's rows from a table, kept up to date while the page is open.
// rows is undefined until the first load works.
export function useRows<T>(tripId: string, table: string, columns: string, order: string) {
  const [rows, setRows] = useState<T[]>()
  const [failed, setFailed] = useState(false)
  const latest = useRef(0)

  const reload = useCallback(async () => {
    const turn = ++latest.current
    const { data, error } = await supabase.from(table).select(columns).eq('trip_id', tripId).order(order)
    if (turn !== latest.current) return // a newer load is on its way
    setFailed(Boolean(error))
    if (!error) setRows(data as T[])
  }, [tripId, table, columns, order])

  useEffect(() => {
    void reload()
    let timer: number | undefined
    const refresh = () => { window.clearTimeout(timer); timer = window.setTimeout(() => void reload(), 250) }
    const channel = supabase.channel(`${table}:${tripId}:${crypto.randomUUID()}`)
    const base = { schema: 'public', table }
    const filter = `trip_id=eq.${tripId}`
    channel.on('postgres_changes', { ...base, event: 'INSERT', filter }, refresh)
    channel.on('postgres_changes', { ...base, event: 'UPDATE', filter }, refresh)
    channel.on('postgres_changes', { ...base, event: 'DELETE' }, refresh)
    channel.subscribe()
    window.addEventListener('online', refresh)
    return () => { window.removeEventListener('online', refresh); latest.current++; window.clearTimeout(timer); void supabase.removeChannel(channel) }
  }, [tripId, table, reload])

  return { rows, failed, reload }
}

// Runs a save, and keeps the button state and error message in one place.
export function useSave() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save(work: () => PromiseLike<{ error: unknown }>, message = "Couldn't save. Check your connection and try again.") {
    setBusy(true)
    setError('')
    const failed = await Promise.resolve(work()).then((r) => Boolean(r.error), () => true)
    setBusy(false)
    if (failed) setError(message)
    return !failed
  }
  return { busy, error, setError, save }
}

export const nameOf = (view: Pick<TripView, 'members' | 'userId'>, id: string | null) =>
  id === view.userId ? 'You' : view.members.find((m) => m.user_id === id)?.profiles?.display_name ?? 'Former traveler'

// Rows have room for a first name. Two people who share one keep their full names.
export function shortName(view: Pick<TripView, 'members' | 'userId'>, id: string | null) {
  const full = nameOf(view, id || null)
  if (id === view.userId || !view.members.some((m) => m.user_id === id)) return full
  const first = full.split(' ')[0]!
  return view.members.filter((m) => m.profiles?.display_name.split(' ')[0] === first).length > 1 ? full : first
}

// The same name inside a sentence: "paid by you".
export const midSentence = (name: string) => (name === 'You' ? 'you' : name)

export const field = (f: FormData, name: string) => String(f.get(name) ?? '').trim()
export const asLink = (text: string) => (/^https?:\/\//i.test(text) ? text : `https://${text}`)
