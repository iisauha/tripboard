import { useState } from 'react'
import { Badge, Icon, type IconName } from '../Icon'
import { Sheet } from '../Sheet'
import { supabase, type Item } from '../supabase'
import { useSave } from '../tools/live'
import { choicesFor, eventIcon } from './eventIcons'
import type { TripView } from './view'
import './eventicon.css'

// The icon before an event's name in its popup. Tapping it opens the ones to pick from, for the
// kinds that have some. In the itinerary the same icon is the checkbox instead.
export function EventIcon({ item, view }: { item: Item; view: TripView }) {
  const [open, setOpen] = useState(false)
  if (!view.canEdit || !choicesFor(item.kind).length) return <span className="eventicon"><Badge name={eventIcon(item)} /></span>
  return <>
    <button type="button" className="eventicon" aria-label="Change icon" onClick={() => setOpen(true)}><Badge name={eventIcon(item)} /><span className="pencil"><Icon name="edit" /></span></button>
    {open && <IconSheet item={item} view={view} onClose={() => setOpen(false)} />}
  </>
}

function IconSheet({ item, view, onClose }: { item: Item; view: TripView; onClose: () => void }) {
  const { busy, error, save } = useSave()
  // Shown right away, while it saves.
  const [picked, setPicked] = useState<IconName>()
  const now = picked ?? eventIcon(item)
  async function pick(name: IconName) {
    if (name === eventIcon(item)) return onClose()
    setPicked(name)
    // Asking for the row back makes an event someone else just deleted an error.
    if (await save(() => supabase.from('items').update({ icon: name === item.kind ? null : name }).eq('id', item.id).select('id').single())) { await view.reload(); onClose() }
    else setPicked(undefined)
  }
  return (
    <Sheet title="Choose icon" onClose={onClose}>
      <div className="iconchoices">{choicesFor(item.kind).map(([name, word]) => (
        <button type="button" key={name} aria-label={word} title={word} aria-pressed={name === now} disabled={busy} onClick={() => void pick(name)}><Badge name={name} /></button>))}</div>
      {error && <p role="alert" className="error">{error}</p>}
    </Sheet>
  )
}
