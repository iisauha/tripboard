import { useState } from 'react'
import { Icon } from '../Icon'
import { supabase, type Item, type Priority } from '../supabase'
import { useSave } from '../tools/live'
import { priorityNames } from './priorityNames'
import type { TripView } from './view'
import './priority.css'

// Whether an event is a must-do or optional, as a row in its popup, in the color its rows get.
// The real list lies unseen over the whole row, and saves as soon as something is picked.
export function PriorityRow({ item, view }: { item: Item; view: TripView }) {
  const { busy, error, save } = useSave()
  // Shown right away, until the saved trip says the same.
  const [picked, setPicked] = useState<Priority | ''>()
  const now = picked ?? item.priority ?? ''
  if (!view.canEdit && !now) return null
  async function pick(next: Priority | '') {
    setPicked(next)
    // Asking for the row back makes an event someone else just deleted an error.
    if (await save(() => supabase.from('items').update({ priority: next || null }).eq('id', item.id).select('id').single())) await view.reload()
    setPicked(undefined)
  }
  return (
    <li className="priority">
      <div>
        <span className="plainicon"><Icon name="star" /></span>
        <span className="name">Priority</span>
        <span className="when" data-priority={now || undefined} aria-hidden={view.canEdit}>{now ? priorityNames[now] : 'Not set'}</span>
        {view.canEdit && <Icon name="right" />}
        {view.canEdit && <select aria-label="Priority" value={now} disabled={busy} onChange={(e) => void pick(e.target.value as Priority | '')}>
          <option value="">Not set</option><option value="must">{priorityNames.must}</option><option value="optional">{priorityNames.optional}</option></select>}
      </div>
      {error && <p role="alert" className="error">{error}</p>}
    </li>
  )
}
