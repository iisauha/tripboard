import { useState } from 'react'
import type { Ends } from '../maps/dayRoute.ts'
import { supabase } from '../supabase'
import { useRows, useSave } from '../tools/live'
import type { TripView } from './view'

type Row = { day: string; start_stop: string | null; end_stop: string | null }

// Where each day's route starts and ends. Saved for everyone on the trip. Someone who can only
// look changes it for themselves, until they leave the page.
export function useDayEnds(view: TripView) {
  const { rows, reload } = useRows<Row>(view.trip.id, 'day_routes', 'day, start_stop, end_stop', 'day')
  const { error, save } = useSave()
  // Shown right away, until the saved trip says the same.
  const [picked, setPicked] = useState<Record<string, Ends>>({})
  const saved = (day: string): Ends => { const r = rows?.find((x) => x.day === day); return { start: r?.start_stop ?? null, end: r?.end_stop ?? null } }

  async function pick(day: string, ends: Ends) {
    setPicked((p) => ({ ...p, [day]: ends }))
    if (!view.canEdit) return
    const table = () => supabase.from('day_routes')
    if (await save(() => ends.start || ends.end ? table().upsert({ trip_id: view.trip.id, day, start_stop: ends.start, end_stop: ends.end }, { onConflict: 'trip_id,day' })
      : table().delete().eq('trip_id', view.trip.id).eq('day', day))) await reload()
    // A newer choice stays until it is saved too.
    setPicked((p) => { if (p[day] !== ends) return p; const { [day]: _, ...rest } = p; return rest })
  }
  return { of: (day: string) => picked[day] ?? saved(day), pick, error }
}
