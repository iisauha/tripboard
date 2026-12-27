import { useState, type FormEvent } from 'react'
import { Fold } from '../Fold'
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
  Packing: ['Passport', 'Wallet and cards', 'Phone and charger', 'Plug adapter', 'Power bank', 'Medicines', 'Toothbrush and toiletries',
    'Underwear and socks', 'Comfortable shoes', 'Warm layer', 'Rain jacket', 'Water bottle'],
  'To do': ['Check passport expiry dates', 'Check entry requirements', 'Tell the bank about the trip', 'Sort out phone data abroad',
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
  const left = (l: List) => entries.rows!.filter((e) => e.list_id === l.id && !e.done).length
  const size = (l: List) => entries.rows!.filter((e) => e.list_id === l.id).length
  const state = (l: List) => (left(l) ? `${left(l)} left` : size(l) ? 'Done' : 'Empty')
  const summary = lists.rows.length === 1 ? `${lists.rows[0]!.title}, ${state(lists.rows[0]!).toLowerCase()}`
    : lists.rows.length ? `${lists.rows.length} lists, ${lists.rows.reduce((n, l) => n + left(l), 0)} left` : ''
  return (
    <section className="card">
      <Fold badge="checklist" title="Lists" summary={summary} empty="Packing, to do">
      <ul className="rows">{lists.rows.map((l) => (
        <li key={l.id}><button onClick={() => setOpen(l.id)}><Badge name={l.visibility === 'private' ? 'lock' : 'people'} />
          <span className="name">{l.title}{l.visibility === 'private' && <small>Only you</small>}</span>
          <span className="when">{state(l)}</span></button></li>
      ))}</ul>
      <button className="more" onClick={() => setOpen('new')}>New list</button>
      </Fold>
      {open === 'new' && <NewList tripId={trip.id} canShare={canEdit} onClose={() => setOpen(null)}
        onSaved={(id) => { setOpen(id); void lists.reload(); void entries.reload() }} />}
      {current && <OpenList key={current.id} list={current} tripId={trip.id} entries={entries.rows.filter((e) => e.list_id === current.id)}
        canChange={canEdit || current.visibility === 'private'} onChanged={() => { void lists.reload(); void entries.reload() }} onClose={() => setOpen(null)} />}
    </section>
  )
}

function NewList({ tripId, canShare, onClose, onSaved }: { tripId: string; canShare: boolean; onClose: () => void; onSaved: (id: string) => void }) {
  const { busy, error, save } = useSave()
  const [kind, setKind] = useState('Packing')
  // Named after its kind until the person types something else.
  const [typed, setTyped] = useState<string>()
  const [shared, setShared] = useState(canShare)
  const title = typed ?? (kind === 'Empty' ? '' : kind)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const id = crypto.randomUUID()
    const labels = STARTERS[kind] ?? []
    if (await save(async () => {
      const made = await supabase.from('trip_lists').insert({ id, trip_id: tripId, title: title.trim(), visibility: shared ? 'shared' : 'private' })
      if (made.error || !labels.length) return made
      return supabase.from('list_items').insert(labels.map((label) => ({ trip_id: tripId, list_id: id, label })))
    })) onSaved(id)
  }
  return (
    <Sheet title="New list" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <div className="choices" role="group" aria-label="Start with">
          {[...Object.keys(STARTERS), 'Empty'].map((k) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>{k}</button>)}
        </div>
        <fieldset disabled={busy}>
          <label className="wide">Name<input required maxLength={120} pattern=".*\S.*" title="A name" value={title} onChange={(e) => setTyped(e.target.value)} /></label>
          {canShare && <div className="wide"><Fold title="Who sees it" summary={shared ? 'Everyone' : 'Only me'}>
            <label><span className="hidden">Who sees it</span><select value={shared ? 'shared' : 'private'} onChange={(e) => setShared(e.target.value === 'shared')}><option value="shared">Everyone</option><option value="private">Only me</option></select></label>
          </Fold></div>}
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
  const [editing, setEditing] = useState(false)
  // Finished before it was opened, so out of the way. A fresh tick stays where it is, to undo.
  const [finished] = useState(() => new Set(entries.filter((e) => e.done).map((e) => e.id)))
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
  const row = (e: Entry) => {
    const done = ticks[e.id] ?? e.done
    return <li key={e.id}><label className="inline"><input type="checkbox" checked={done} disabled={!canChange} onChange={(x) => void tick(e, x.target.checked)} />
      <span className={done ? 'name ticked' : 'name'}>{e.label}</span></label>
      {editing && <button className="cardicon" aria-label={`Remove ${e.label}`} disabled={busy}
        onClick={() => void save(() => supabase.from('list_items').delete().eq('id', e.id)).then((ok) => ok && onChanged())}><Icon name="close" /></button>}</li>
  }
  const old = entries.filter((e) => finished.has(e.id))
  const current = entries.filter((e) => !finished.has(e.id))
  return (
    <Sheet title={list.title} onClose={onClose}>
      {!editing && old.length > 0 && !current.length && <p className="lead">All done.</p>}
      <ul className="rows ticks">{(editing ? entries : current).map(row)}</ul>
      {canChange && <form className="addrow" onSubmit={(e) => void add(e)}>
        <input name="label" aria-label="New entry" placeholder="Add something" required maxLength={200} autoComplete="off" /><button disabled={busy}>Add</button></form>}
      {error && <p role="alert" className="error">{error}</p>}
      {!editing && old.length > 0 && <div className="spaced"><Fold title="Done" summary={String(old.length)}><ul className="rows ticks">{old.map(row)}</ul></Fold></div>}
      {canChange && <div className="actions">
        <button onClick={() => { setEditing(!editing); setConfirming(false) }}>{editing ? 'Finish editing' : 'Edit list'}</button>
        {editing && <button className="danger" disabled={busy} onClick={() => void removeList()}>{confirming ? 'Tap again to delete' : 'Delete list'}</button>}
      </div>}
    </Sheet>
  )
}
