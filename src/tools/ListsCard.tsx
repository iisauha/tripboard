import { useState, type FormEvent } from 'react'
import { Badge, Icon } from '../Icon'
import { Sheet } from '../Sheet'
import { supabase } from '../supabase'
import type { TripView } from '../trip/view'
import { Unavailable } from './ExpensesCard'
import { field, useRows, useSave } from './live'
import './tools.css'

type List = { id: string; title: string; visibility: 'shared' | 'private' }
type Entry = { id: string; list_id: string; label: string; done: boolean }

const STARTERS: Record<string, string[]> = {
  empty: [],
  packing: ['Passport', 'Wallet and cards', 'Phone and charger', 'Plug adapter', 'Power bank', 'Medicines', 'Toothbrush and toiletries',
    'Underwear and socks', 'Comfortable shoes', 'Warm layer', 'Rain jacket', 'Water bottle'],
  todo: ['Check passport expiry dates', 'Check entry requirements', 'Tell the bank about the trip', 'Sort out phone data abroad',
    'Buy travel insurance', 'Check in online', 'Download offline maps'],
}

export function ListsCard({ view }: { view: TripView }) {
  const { trip, canEdit } = view
  const lists = useRows<List>(trip.id, 'trip_lists', 'id, title, visibility', 'created_at')
  const entries = useRows<Entry>(trip.id, 'list_items', 'id, list_id, label, done', 'created_at')
  const [open, setOpen] = useState<string | null>(null)
  if (!lists.rows || !entries.rows) return lists.failed || entries.failed
    ? <Unavailable title="Lists" icon="checklist" retry={() => { void lists.reload(); void entries.reload() }} /> : null

  const current = lists.rows.find((l) => l.id === open)
  return (
    <section className="card">
      <header><Badge name="checklist" /><h2>Lists</h2>
        <button className="cardicon add" aria-label="New list" onClick={() => setOpen('new')}><Icon name="plus" /></button></header>
      <ul>{lists.rows.map((l) => {
        const own = entries.rows!.filter((e) => e.list_id === l.id)
        return <li key={l.id}><button onClick={() => setOpen(l.id)}><Badge name={l.visibility === 'private' ? 'lock' : 'people'} />
          <span className="name">{l.title}<small>{l.visibility === 'private' ? 'Only you' : 'Everyone'}</small></span>
          <span className="when">{own.filter((e) => e.done).length} of {own.length}</span></button></li>
      })}</ul>
      {lists.rows.length === 0 && <p className="empty">Packing, shopping, things to do before you go.</p>}
      {open === 'new' && <NewList tripId={trip.id} canShare={canEdit} onClose={() => setOpen(null)}
        onSaved={(id) => { setOpen(id); void lists.reload(); void entries.reload() }} />}
      {current && <OpenList key={current.id} list={current} tripId={trip.id} entries={entries.rows.filter((e) => e.list_id === current.id)}
        canChange={canEdit || current.visibility === 'private'} onChanged={() => { void lists.reload(); void entries.reload() }} onClose={() => setOpen(null)} />}
    </section>
  )
}

function NewList({ tripId, canShare, onClose, onSaved }: { tripId: string; canShare: boolean; onClose: () => void; onSaved: (id: string) => void }) {
  const { busy, error, save } = useSave()
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const id = crypto.randomUUID()
    const labels = STARTERS[field(f, 'starter')] ?? []
    if (await save(async () => {
      const made = await supabase.from('trip_lists').insert({ id, trip_id: tripId, title: field(f, 'title'), visibility: canShare ? field(f, 'visibility') : 'private' })
      if (made.error || !labels.length) return made
      return supabase.from('list_items').insert(labels.map((label) => ({ trip_id: tripId, list_id: id, label })))
    })) onSaved(id)
  }
  return (
    <Sheet title="New list" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <fieldset disabled={busy}>
          <label className="wide">Name<input name="title" required maxLength={120} placeholder="Packing" /></label>
          <label>Start with<select name="starter"><option value="packing">Packing basics</option><option value="todo">Before you go</option><option value="empty">Nothing</option></select></label>
          {canShare && <label>Who sees it<select name="visibility"><option value="shared">Everyone</option><option value="private">Only me</option></select></label>}
        </fieldset>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="actions"><button className="primary" disabled={busy}>Create</button></div>
      </form>
    </Sheet>
  )
}

function OpenList({ list, tripId, entries, canChange, onChanged, onClose }: {
  list: List; tripId: string; entries: Entry[]; canChange: boolean; onChanged: () => void; onClose: () => void
}) {
  const { busy, error, save } = useSave()
  const [confirming, setConfirming] = useState(false)
  // Shows a tick straight away, before the server answers.
  const [ticks, setTicks] = useState<Record<string, boolean>>({})

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const label = field(new FormData(form), 'label')
    if (label && await save(() => supabase.from('list_items').insert({ trip_id: tripId, list_id: list.id, label }))) { form.reset(); onChanged() }
  }
  async function tick(entry: Entry, done: boolean) {
    setTicks((t) => ({ ...t, [entry.id]: done }))
    if (!await save(() => supabase.from('list_items').update({ done }).eq('id', entry.id))) setTicks((t) => ({ ...t, [entry.id]: !done }))
    else onChanged()
  }
  async function removeList() {
    if (!confirming) return setConfirming(true)
    if (await save(() => supabase.from('trip_lists').delete().eq('id', list.id), "Couldn't delete it. Try again.")) { onChanged(); onClose() }
  }
  return (
    <Sheet title={list.title} onClose={onClose}>
      <ul className="rows">{entries.map((e) => {
        const done = ticks[e.id] ?? e.done
        return <li key={e.id}><label className="inline"><input type="checkbox" checked={done} disabled={!canChange} onChange={(x) => void tick(e, x.target.checked)} />
          <span className={done ? 'name ticked' : 'name'}>{e.label}</span></label>
          {canChange && <button className="cardicon" aria-label={`Remove ${e.label}`} disabled={busy}
            onClick={() => void save(() => supabase.from('list_items').delete().eq('id', e.id)).then((ok) => ok && onChanged())}><Icon name="close" /></button>}</li>
      })}</ul>
      {canChange && <form className="addrow" onSubmit={(e) => void add(e)}>
        <input name="label" aria-label="New entry" placeholder="Add something" required maxLength={200} autoComplete="off" /><button disabled={busy}>Add</button></form>}
      {error && <p role="alert" className="error">{error}</p>}
      {canChange && <div className="actions"><button className="danger" disabled={busy} onClick={() => void removeList()}>{confirming ? 'Tap again to delete' : 'Delete list'}</button></div>}
    </Sheet>
  )
}
