import { useState, type FormEvent } from 'react'
import { Badge, Icon } from '../Icon'
import { PlacePicker, type Picked } from '../maps/PlacePicker'
import { hasPosition } from '../maps/routes'
import { Sheet } from '../Sheet'
import { supabase, type Item, type OptionGroup } from '../supabase'
import { clock, shortDay } from '../time'
import { asLink, field, nameOf, useRows, useSave } from '../tools/live'
import { about, backupsOf, isHeld, type Choice } from './backups'
import { sortDay } from './order'
import { isRide } from './schedule'
import type { TripView } from './view'
import './backups.css'

const REASONS = ["If it's full", 'If tired', 'If it rains', 'If it costs too much']
const CANT_SWAP = "Couldn't swap. Check your connection and try again."
const swapIn = (id: string) => supabase.rpc('swap_backup', { p_item: id })

// An event's backups, inside its details. Swapping puts one on the itinerary and keeps
// the event as a backup, so the same button brings it back.
export function Backups({ event, view, onSwapped }: { event: Item; view: TripView; onSwapped: (now: Item) => void }) {
  const { busy, error, save } = useSave()
  const [adding, setAdding] = useState(false)
  const [asking, setAsking] = useState<{ to: Item; why: string } | null>(null)
  const backups = backupsOf(event, view.items)
  if (event.kind === 'flight' || isRide(event) || !event.day || event.plan === 'B') return null
  if (!view.canEdit && !backups.length) return null

  async function swap(to: Item) {
    setAsking(null)
    if (await save(() => swapIn(to.id), CANT_SWAP)) { view.reload(); onSwapped(to) }
  }
  // Nothing here cancels a booking, so say so before leaving one behind.
  async function ask(to: Item) {
    let why = isHeld(event) ? `${event.title} is booked${event.reserved_time ? ` for ${clock(event.reserved_time)}` : ''}.` : ''
    if (!why) await save(async () => {
      const { data, error } = await supabase.rpc('trip_reservations', { p_trip: view.trip.id })
      if (error) why = `Couldn't check whether ${event.title} is booked.`
      else if ((data as { item_id: string }[]).some((b) => b.item_id === event.id)) why = `${event.title} has a booking.`
      return { error: null }
    })
    if (why) setAsking({ to, why })
    else await swap(to)
  }

  return (
    <section className="bookings backups">
      <h3>Backups</h3>
      {backups.length > 0 && <ul className="rows">{backups.map((i) => (
        <li key={i.id} className="option">
          <button className="optionname" onClick={() => view.open({ sheet: 'item', kind: i.kind, item: i })}>
            <span className="name"><span>{i.title}</span>{about(i) && <small className={isHeld(i) ? 'held' : undefined}>{about(i)}</small>}</span></button>
          {view.canEdit && <button disabled={busy || (i.kind === 'lodging') !== (event.kind === 'lodging')} aria-label={`Swap in ${i.title}`} onClick={() => void ask(i)}>Swap in</button>}
        </li>))}</ul>}
      {asking && <div className="swapask" role="alert">
        <p><b>{asking.why}</b> Swapping doesn't cancel it. If you won't go, cancel it with them yourself.</p>
        <div className="actions"><button className="primary" disabled={busy} onClick={() => void swap(asking.to)}>Swap anyway</button>
          <button disabled={busy} onClick={() => setAsking(null)}>Don't swap</button></div>
      </div>}
      {error && <p role="alert" className="error">{error}</p>}
      {adding ? <AddBackup view={view} event={event} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); view.reload() }} />
        : view.canEdit && !asking && <button className="more" onClick={() => setAdding(true)}>Add a backup</button>}
    </section>
  )
}

// Something new, or something already saved. For an event, or for a choice nobody has made yet.
function AddBackup({ view, event, group, onClose, onSaved }: { view: TripView; event?: Item; group?: OptionGroup; onClose: () => void; onSaved: () => void }) {
  const { busy, error, save } = useSave()
  const [saved, setSaved] = useState('')
  const [title, setTitle] = useState('')
  const [reason, setReason] = useState('')
  const [place, setPlace] = useState<Picked>({})
  const stay = event ? event.kind === 'lodging' : false
  const free = view.items.filter((i) => !i.option_group_id && i.id !== event?.id && i.kind !== 'flight' && (i.kind === 'lodging') === stay && (!i.day || (i.plan === 'B' && i.day === event?.day)))
  const near = event && hasPosition(event) ? event : view.items.find(hasPosition)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const link = field(new FormData(e.currentTarget), 'url')
    if (await save(async () => {
      const made = event ? await supabase.rpc('backup_group', { p_item: event.id }) : { data: group!.id, error: null }
      if (made.error) return made
      const about = { option_group_id: made.data as string, backup_reason: reason.trim() || null }
      if (saved) return supabase.from('items').update({ ...about, day: null, plan: 'A' }).eq('id', saved)
      return supabase.from('items').insert({
        ...about, day: null, trip_id: view.trip.id, kind: event?.kind ?? view.items.find((i) => i.option_group_id === group!.id)?.kind ?? 'activity', city_id: event?.city_id ?? null, title: title.trim(),
        address: place.address?.slice(0, 300) ?? null, lat: place.lat ?? null, lng: place.lng ?? null, url: link ? asLink(link) : place.url ?? null,
      })
    })) onSaved()
  }
  return (
    <form onSubmit={(e) => void submit(e)}>
      <fieldset disabled={busy}>
        {free.length > 0 && <label className="wide">Which place<select value={saved} onChange={(e) => setSaved(e.target.value)}>
          <option value="">Somewhere new</option>{free.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}</select></label>}
        {!saved && <>
          <PlacePicker near={near} onPick={(p) => { setPlace((old) => ({ ...old, ...p })); if (p.title && !title.trim()) setTitle(p.title.slice(0, 200)) }} />
          <label className="wide">Name<input required maxLength={200} pattern=".*\S.*" title="A name" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label className="wide">Link<input name="url" inputMode="url" maxLength={1990} pattern="\S+" title="A web address without spaces" /></label></>}
        <ReasonField value={reason} onChange={setReason} />
      </fieldset>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="actions"><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Add'}</button><button type="button" disabled={busy} onClick={onClose}>Cancel</button></div>
    </form>
  )
}

export const ReasonField = ({ value, onChange }: { value: string; onChange: (reason: string) => void }) => (
  <div className="wide reason">
    <label>When to use it<input name="reason" maxLength={80} value={value} onChange={(e) => onChange(e.target.value)} /></label>
    <div className="reasons">{REASONS.map((r) => <button key={r} type="button" aria-pressed={value === r} onClick={() => onChange(value === r ? '' : r)}>{r}</button>)}</div>
  </div>
)

// A saved Plan B item belongs to a day, not an event. Naming its event makes it a backup.
export function BackupFor({ item, view, onDone }: { item: Item; view: TripView; onDone: () => void }) {
  const { busy, error, save } = useSave()
  const events = sortDay(view.items.filter((i) => i.day === item.day && i.plan === 'A' && i.kind !== 'flight' && i.kind !== 'note' && !isRide(i) && (i.kind === 'lodging') === (item.kind === 'lodging')))
  if (!view.canEdit || item.plan !== 'B' || !item.day || item.option_group_id || item.kind === 'flight' || !events.length) return null
  async function attach(event: string) {
    if (await save(async () => {
      const made = await supabase.rpc('backup_group', { p_item: event })
      return made.error ? made : supabase.from('items').update({ option_group_id: made.data as string, day: null, plan: 'A', backup_reason: item.backup_reason ?? 'If tired or it rains' }).eq('id', item.id)
    })) { view.reload(); onDone() }
  }
  return <>
    <label className="spaced">Make it a backup for<select value="" disabled={busy} onChange={(e) => void attach(e.target.value)}>
      <option value="" disabled>Choose an event</option>{events.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}</select></label>
    {error && <p role="alert" className="error">{error}</p>}
  </>
}

// One row for each choice still to make, for the list of things without a day.
export function UndecidedRows({ view, choices, onChanged }: { view: TripView; choices: Choice[]; onChanged: () => void }) {
  const [open, setOpen] = useState('')
  const shown = choices.find((w) => w.group.id === open)
  return <>
    {choices.map(({ group, options }) => (
      <li key={group.id}><button onClick={() => setOpen(group.id)}><Badge name={options[0]!.kind} />
        <span className="name">{group.title}<small>{options.length} {options.length === 1 ? 'option' : 'options'} to pick from</small></span>
        <span className="when">{group.day ? shortDay(group.day) : ''}</span></button></li>))}
    {shown && <PickSheet view={view} {...shown} onChanged={onChanged} onClose={() => setOpen('')} />}
  </>
}

type Vote = { item_id: string; user_id: string }
// Everyone votes, an editor picks. The rest become its backups.
function PickSheet({ view, group, options, onChanged, onClose }: { view: TripView; group: OptionGroup; options: Item[]; onChanged: () => void; onClose: () => void }) {
  const votes = useRows<Vote>(view.trip.id, 'option_votes', 'item_id, user_id', 'created_at')
  const { busy, error, save } = useSave()
  const [adding, setAdding] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [day, setDay] = useState(group.day ?? '')
  const tally = (i: Item) => votes.rows?.filter((v) => v.item_id === i.id) ?? []

  async function vote(i: Item, mine: boolean) {
    const table = supabase.from('option_votes')
    if (await save(() => (mine ? table.delete().eq('item_id', i.id).eq('user_id', view.userId) : table.insert({ trip_id: view.trip.id, item_id: i.id })))) void votes.reload()
  }
  async function pick(i: Item) {
    if (await save(async () => {
      const moved = day === (group.day ?? '') ? { error: null } : await supabase.from('option_groups').update({ day }).eq('id', group.id)
      return moved.error ? moved : swapIn(i.id)
    })) { onClose(); onChanged(); view.reload() }
  }
  async function remove() {
    if (!deleting) return setDeleting(true)
    if (await save(() => supabase.from('option_groups').delete().eq('id', group.id))) { onClose(); onChanged(); view.reload() }
  }
  return (
    <Sheet title={group.title} onClose={onClose}>
      {view.canEdit && <label>Day<select value={day} disabled={busy} onChange={(e) => setDay(e.target.value)}>
        <option value="" disabled>Choose a day to pick one</option>{[...new Set([...view.days, ...(day ? [day] : [])])].sort().map((d) => <option key={d} value={d}>{shortDay(d)}</option>)}</select></label>}
      <ul className="rows">{[...options].sort((a, b) => tally(b).length - tally(a).length || a.title.localeCompare(b.title)).map((i) => {
        const voters = tally(i)
        const mine = voters.some((v) => v.user_id === view.userId)
        return <li key={i.id} className="option">
          <button className="optionname" onClick={() => view.open({ sheet: 'item', kind: i.kind, item: i })}>
            <span className="name"><span>{i.title}</span><small>{voters.map((v) => nameOf(view, v.user_id)).join(', ') || about(i)}</small></span></button>
          <button className="vote" aria-pressed={mine} aria-label={`Vote for ${i.title}, ${voters.length} so far`} disabled={busy} onClick={() => void vote(i, mine)}><Icon name="heart" />{voters.length}</button>
          {view.canEdit && <button disabled={busy || !day} aria-label={`Pick ${i.title}`} onClick={() => void pick(i)}>Pick</button>}
        </li>
      })}</ul>
      {error && <p role="alert" className="error">{error}</p>}
      {view.canEdit && (adding ? <AddBackup view={view} group={group} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); view.reload() }} />
        : <><p className="hint">The one you pick goes on that day. The rest become its backups.</p>
          <div className="cardlinks"><button className="more" onClick={() => setAdding(true)}>Add an option</button>
            <button className="more quiet" disabled={busy} onClick={() => void remove()}>{deleting ? 'Tap again to split them up' : 'Keep as separate places'}</button></div></>)}
    </Sheet>
  )
}

