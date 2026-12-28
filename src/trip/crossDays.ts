import { useState } from 'react'
import { supabase } from '../supabase'
import { useSave } from '../tools/live'
import type { TripView } from './view'

// Crossing off a whole day. The events keep their own crosses, so bringing it back changes none of them.
export function useCrossDays(view: TripView) {
  const { error, save } = useSave()
  // Shown right away, until the saved trip says the same.
  const [marks, setMarks] = useState<Record<string, boolean>>({})
  const [failed, setFailed] = useState('')
  const isDone = (day: string) => marks[day] ?? view.crossedDays.includes(day)

  async function cross(day: string) {
    if (day in marks) return // still saving
    const on = !isDone(day)
    const table = () => supabase.from('crossed_days')
    setMarks((m) => ({ ...m, [day]: on }))
    setFailed(day)
    if (await save(() => on ? table().upsert({ trip_id: view.trip.id, day }, { onConflict: 'trip_id,day', ignoreDuplicates: true })
      : table().delete().eq('trip_id', view.trip.id).eq('day', day))) await view.reload()
    setMarks(({ [day]: _, ...rest }) => rest)
  }
  return { isDone, cross: view.canEdit ? cross : undefined, errorOn: (day: string) => (day === failed ? error : '') }
}
