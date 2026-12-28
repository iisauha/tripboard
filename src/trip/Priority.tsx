import { useState } from 'react'
import { SelectPill } from '../Form'
import { supabase, type Item, type Priority } from '../supabase'
import { useSave } from '../tools/live'
import { priorityNames } from './priorityNames'
import type { TripView } from './view'
import './priority.css'

// Whether an event is a must-do or optional, in the color its row gets. Saved as soon as it is picked.
export function PriorityPick({ item, view }: { item: Item; view: TripView }) {
  const { busy, error, save } = useSave()
  // Shown right away, until the saved trip says the same.
  const [picked, setPicked] = useState<Priority | ''>()
  const now = picked ?? item.priority ?? ''
  if (!view.canEdit) return now && <p className="prioritytag" data-priority={now}>{priorityNames[now]}</p>
  async function pick(next: Priority | '') {
    setPicked(next)
    // Asking for the row back makes an event someone else just deleted an error.
    if (await save(() => supabase.from('items').update({ priority: next || null }).eq('id', item.id).select('id').single())) await view.reload()
    setPicked(undefined)
  }
  return (
    <div className="priority" data-priority={now || undefined}>
      <SelectPill label="Must-do or optional" value={now} disabled={busy} onChange={(v) => void pick(v as Priority | '')}
        options={[['', 'Not marked', 'Must-do?'], ['must', priorityNames.must], ['optional', priorityNames.optional]]} />
      {error && <p role="alert" className="error">{error}</p>}
    </div>
  )
}
