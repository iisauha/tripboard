import { useState } from 'react'
import { Icon } from '../Icon'
import { hasPosition } from '../maps/routes'
import { Sheet } from '../Sheet'
import { supabase, type Item } from '../supabase'
import { clock } from '../time'
import type { TripView } from '../trip/view'
import { useSave } from './live'
import { cannotMove, changesFor, dayLength, shorterOrder, undoFor, usuallyFixed, type Change } from './reorder'
import './tools.css'

const distance = (km: number) => `${km < 10 ? km.toFixed(1) : Math.round(km)} km`

// Pass the day's Plan A items in order.
export function Reorder({ day, items, view }: { day: string; items: Item[]; view: TripView }) {
  const [open, setOpen] = useState(false)
  const [undo, setUndo] = useState<Change[] | null>(null)
  const { busy, error, setError, save } = useSave()
  if (!view.canEdit) return null
  const enough = items.filter((i) => !cannotMove(i)).length >= 2 && items.filter(hasPosition).length >= 3
  if (!enough && !undo) return null

  async function send(changes: Change[]) {
    let saved: { id: string; updated_at: string }[] = []
    const ok = await save(async () => {
      const { data, error } = await supabase.rpc('reorder_day', { p_trip: view.trip.id, p_day: day, p_changes: changes })
      saved = (data ?? []) as typeof saved
      return { error }
    }, "Couldn't save the order. If someone else just changed this day, look at it again first.")
    view.reload()
    return ok ? saved : null
  }
  async function apply(order: Item[]) {
    const saved = await send(changesFor(items, order))
    if (saved) { setUndo(undoFor(items, saved)); setOpen(false) }
  }

  return (
    <div className="reorder">
      {undo
        ? <p role="status"><span>New order saved.</span><button disabled={busy} onClick={() => void send(undo).then((ok) => ok && setUndo(null))}>Undo</button></p>
        : <button className="more" onClick={() => { setError(''); setOpen(true) }}>Find a shorter order</button>}
      {error && !open && <p role="alert" className="error">{error}</p>}
      {open && <Preview items={items} busy={busy} error={error} onApply={(o) => void apply(o)} onClose={() => setOpen(false)} />}
    </div>
  )
}

function Preview({ items, busy, error, onApply, onClose }: {
  items: Item[]; busy: boolean; error: string; onApply: (order: Item[]) => void; onClose: () => void
}) {
  const [fixed, setFixed] = useState(() => new Set(items.filter(usuallyFixed).map((i) => i.id)))
  const order = shorterOrder(items, fixed)
  const before = dayLength(items)
  const saved = before - dayLength(order)
  const worthIt = saved >= 0.1
  const shown = worthIt ? order : items
  function toggle(id: string) {
    const next = new Set(fixed)
    if (!next.delete(id)) next.add(id)
    setFixed(next)
  }
  return (
    <Sheet title="A shorter order" onClose={onClose}>
      <p className="lead">{worthIt ? `About ${distance(before - saved)} instead of ${distance(before)}, estimated from straight lines.`
        : 'This is already about as short as it gets. Unlock a stop to try more orders.'}</p>
      <ul className="rows">{shown.map((i, n) => {
        const slot = items[n]!
        const stuck = cannotMove(i)
        const held = stuck || fixed.has(i.id)
        return <li key={i.id}><span className="slot">{clock(slot.start_time) || n + 1}</span>
          <span className="name">{i.title}
            {slot.id !== i.id && <small className="moved">Was {clock(i.start_time) || `number ${items.indexOf(i) + 1}`}</small>}
            {i.reserved_time && <small>Reserved for {clock(i.reserved_time)}</small>}
            {!hasPosition(i) && i.kind !== 'flight' && i.kind !== 'note' && <small>Not on the map, so it stays put</small>}</span>
          {!stuck && <button className="lockbutton" aria-pressed={held} aria-label={`Keep ${i.title} in place`} onClick={() => toggle(i.id)}>
            <Icon name="lock" />{held ? 'Locked' : 'Can move'}</button>}</li>
      })}</ul>
      <p className="hint">Stops trade time slots. Check opening hours and how long you want at each. Travel times you typed are cleared where the stop before has changed.</p>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="actions"><button className="primary" disabled={busy || !worthIt} onClick={() => onApply(order)}>{busy ? 'Saving…' : 'Use this order'}</button></div>
    </Sheet>
  )
}
