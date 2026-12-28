import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Actions, Big, Line, Lines, Pick, TextButton } from '../Form'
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
  'Before you go': ['Check passport expiry dates', 'Check entry requirements', 'Tell the bank about the trip', 'Sort out phone data abroad',
    'Buy travel insurance', 'Check in online', 'Download offline maps'],
}

export function ListsCard({ view }: { view: TripView }) {
  const { trip, canEdit } = view
  const lists = useRows<List>(trip.id, 'trip_lists', 'id, title, visibility', 'created_at')
  const entries = useRows<Entry>(trip.id, 'list_items', 'id, list_id, label, done', 'created_at')
  const [open, setOpen] = useState<string | null>(null)
  // A list just made. "New list" stays up until it has loaded, then hands over in one step:
  // a gap between two sheets steps the history back, which can close the second one.
  const [made, setMade] = useState<string | null>(null)
  if (made && lists.rows?.some((l) => l.id === made)) { setMade(null); setOpen(made) }
  if (!lists.rows || !entries.rows) return lists.failed || entries.failed
    ? <Unavailable title="Lists" icon="checklist" retry={() => { void lists.reload(); void entries.reload() }} /> : null

  const current = lists.rows.find((l) => l.id === open)
  const left = (l: List) => entries.rows!.filter((e) => e.list_id === l.id && !e.done).length
  const state = (l: List) => (left(l) ? `${left(l)} left` : entries.rows!.some((e) => e.list_id === l.id) ? 'Done' : 'Empty')
  return (
    <section className="card">
      <header><Badge name="checklist" /><h2>Lists</h2>
        <button className="cardicon add" aria-label="New list" onClick={() => setOpen('new')}><Icon name="plus" /></button></header>
      {lists.rows.length > 0 ? <Lines>{lists.rows.map((l) => (
        <Line key={l.id} arrow={false} icon={/pack|bag|luggage/i.test(l.title) ? 'bag' : 'check'} title={l.title} value={state(l)} onClick={() => setOpen(l.id)} />
      ))}</Lines> : <p className="empty">What to pack, and what to do before you go.</p>}
      {open === 'new' && <NewList tripId={trip.id} canShare={canEdit} saved={made !== null} onClose={() => { setOpen(null); setMade(null) }}
        onSaved={(id) => { setMade(id); void lists.reload(); void entries.reload() }} />}
      {current && <OpenList key={current.id} list={current} tripId={trip.id} entries={entries.rows.filter((e) => e.list_id === current.id)}
        canChange={canEdit || current.visibility === 'private'} onChanged={() => { void lists.reload(); void entries.reload() }} onClose={() => setOpen(null)} />}
    </section>
  )
}

function NewList({ tripId, canShare, saved, onClose, onSaved }: {
  tripId: string; canShare: boolean; saved: boolean; onClose: () => void; onSaved: (id: string) => void
}) {
  const { busy: saving, error, save } = useSave()
  const busy = saving || saved
  const closed = useRef(false)
  useEffect(() => { closed.current = false; return () => { closed.current = true } }, [])
  const [kind, setKind] = useState('Packing')
  // Named after what it starts with until the person types something else.
  const [typed, setTyped] = useState<string>()
  const [visibility, setVisibility] = useState<string>(canShare ? 'shared' : 'private')
  const title = typed ?? kind
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const id = crypto.randomUUID()
    const labels = STARTERS[kind] ?? []
    if (await save(async () => {
      const made = await supabase.from('trip_lists').insert({ id, trip_id: tripId, title: title.trim(), visibility })
      if (made.error || !labels.length) return made
      return supabase.from('list_items').insert(labels.map((label) => ({ trip_id: tripId, list_id: id, label })))
    }) && !closed.current) onSaved(id)
  }
  return (
    <Sheet title="New list" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <fieldset disabled={busy} className="stack">
          <Big label="Name" icon="checklist" required maxLength={120} pattern=".*\S.*" title="A name" value={title} onChange={(e) => setTyped(e.target.value)} />
          <Pick label="Start with" value={kind} onChange={setKind} options={[...Object.keys(STARTERS).map((k) => [k, k] as const), ['', 'Nothing']]} />
          {canShare && <Pick label="Who sees it" value={visibility} onChange={setVisibility} options={[['shared', 'Everyone'], ['private', 'Only me']]} />}
        </fieldset>
        {error && <p role="alert" className="error">{error}</p>}
        <Actions><button className="primary" disabled={busy}>Create list</button></Actions>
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
  // What was done before it was opened goes last. A fresh tick stays where it is, to undo.
  const [finished] = useState(() => new Set(entries.filter((e) => e.done).map((e) => e.id)))
  // Shows a tick straight away, before the server answers.
  const [ticks, setTicks] = useState<Record<string, boolean>>({})

  // Its button is never disabled, because Return does nothing then, such as while a tick is saving.
  const adding = useRef(false)
  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const label = field(new FormData(form), 'label')
    if (!label || adding.current) return
    adding.current = true
    if (await save(() => supabase.from('list_items').insert({ trip_id: tripId, list_id: list.id, label }))) { form.reset(); onChanged() }
    adding.current = false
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
  const sorted = [...entries.filter((e) => !finished.has(e.id)), ...entries.filter((e) => finished.has(e.id))]
  return (
    <Sheet title={list.title} onClose={onClose}>
      <ul className="ticks">{sorted.map(row)}</ul>
      {!canChange && !entries.length && <p className="empty">Nothing here yet.</p>}
      {canChange && <form className="addrow" onSubmit={(e) => void add(e)}>
        <Big label="Add something" icon="plus" name="label" required maxLength={200} pattern=".*\S.*" title="Something to add" enterKeyHint="done" />
        <button className="hidden">Add</button></form>}
      {error && <p role="alert" className="error">{error}</p>}
      {canChange && <div className="last">{editing
        ? <TextButton danger disabled={busy} onClick={() => void removeList()}>{confirming ? 'Tap again to delete the list' : 'Delete list'}</TextButton>
        : <TextButton onClick={() => setEditing(true)}>Edit list</TextButton>}</div>}
    </Sheet>
  )
}
