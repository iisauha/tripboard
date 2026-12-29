import { useState, type FormEvent } from 'react'
import { Actions, Ask, Chosen, Line, Lines, NameRow, Pick, TextButton, TextPill } from '../Form'
import { Badge, Icon } from '../Icon'
import { FindPlace, type Found } from '../maps/FindPlace'
import { cityFor, nearOn } from '../maps/near'
import { fullAddress, hasPosition } from '../maps/routes'
import { Sheet } from '../Sheet'
import { supabase, type Item, type OptionGroup } from '../supabase'
import { shortDay } from '../time'
import { nameOf, useRows, useSave } from '../tools/live'
import { about, backupsOf, choiceName, isHeld, type Choice } from './backups'
import { eventIcon } from './eventIcons'
import { NewFork } from './Fork'
import { replaceable } from './forks'
import { heldWhy } from './held'
import { sortDay } from './order'
import { isRide } from './schedule'
import type { TripView } from './view'
import './backups.css'

const REASONS = ["If it's full", "If we're tired", 'If it rains', 'If it costs too much']
const CANT_SWAP = "Couldn't swap. Check your connection and try again."
const swapIn = (id: string) => supabase.rpc('swap_backup', { p_item: id })

export const HeldWarning = ({ why, what, busy, go, onGo, stay, onStay }: { why: string; what: string; busy: boolean; go: string; onGo: () => void; stay: string; onStay: () => void }) => (
  <div className="swapask" role="alert">
    <p><b>{why}</b> {what} doesn't cancel bookings. If you won't go, cancel with them yourself.</p>
    <div className="actions"><button type="button" className="primary" disabled={busy} onClick={onGo}>{go}</button>
      <button type="button" disabled={busy} onClick={onStay}>{stay}</button></div>
  </div>
)

// An event's backups, and the way to a plan B for more than this one event. Using one puts it
// on the itinerary and keeps the event as a backup, so the same button brings it back.
export function BackupsSheet({ event, view, onSwapped, onFork, onClose }: { event: Item; view: TripView; onSwapped: (now: Item) => void; onFork: (id: string) => void; onClose: () => void }) {
  const { busy, error, save } = useSave()
  const [step, setStep] = useState<'add' | 'fork' | ''>('')
  const [asking, setAsking] = useState<{ to: Item; why: string } | null>(null)
  const backups = backupsOf(event, view.items)

  async function swap(to: Item) {
    setAsking(null)
    if (await save(() => swapIn(to.id), CANT_SWAP)) { view.reload(); onSwapped(to) }
  }
  // Nothing here cancels a booking, so say so before leaving one behind.
  async function ask(to: Item) {
    let why = ''
    await save(async () => { why = await heldWhy([event], view); return { error: null } })
    if (why) setAsking({ to, why })
    else await swap(to)
  }

  if (step === 'add') return <AddBackup view={view} event={event} onClose={() => setStep('')} onSaved={() => { setStep(''); view.reload() }} />
  if (step === 'fork') return <NewFork event={event} view={view} onClose={() => setStep('')} onSaved={(id) => { view.reload(); onFork(id) }} />
  return (
    <Sheet title="Backups" onClose={onClose}>
      <p className="lead">In case {event.title} doesn't work out.</p>
      <ul className="lines">{backups.map((i) => (
        <li key={i.id}><div>
          <button type="button" className="spare" onClick={() => view.open({ sheet: 'item', kind: i.kind, item: i })}><Badge name={eventIcon(i)} />
            <span className="name">{i.title}{about(i) && <small className={isHeld(i) ? 'held' : undefined}>{about(i)}</small>}</span></button>
          {view.canEdit && <button type="button" className="use" disabled={busy || (i.kind === 'lodging') !== (event.kind === 'lodging')} aria-label={`Use ${i.title}`} onClick={() => void ask(i)}>Use this</button>}
        </div></li>))}</ul>
      {asking && <HeldWarning why={asking.why} what="Swapping" busy={busy} go="Swap anyway" onGo={() => void swap(asking.to)} stay="Don't swap" onStay={() => setAsking(null)} />}
      {error && <p role="alert" className="error">{error}</p>}
      {view.canEdit && !asking && <TextButton onClick={() => setStep('add')}>Add backup</TextButton>}
      {(event.fork_id || (view.canEdit && replaceable(event, view.items).length > 0)) && !asking && <Lines>
        <Line icon="fork" title={event.fork_id ? 'Plan A and plan B' : 'Plan B from here'} note={event.fork_id ? 'For this part of the day' : 'Change more than this one event'}
          onClick={() => (event.fork_id ? onFork(event.fork_id) : setStep('fork'))} /></Lines>}
    </Sheet>
  )
}

// Something new, or something already saved. For an event, or for a choice nobody has made yet.
function AddBackup({ view, event, group, onClose, onSaved }: { view: TripView; event?: Item; group?: OptionGroup; onClose: () => void; onSaved: () => void }) {
  const { busy, error, save } = useSave()
  const [saved, setSaved] = useState('')
  const [finding, setFinding] = useState(true)
  const [reason, setReason] = useState('')
  const [place, setPlace] = useState<Found>({ title: '' })
  const [name, setName] = useState('')
  const placed = Boolean(place.address) || place.lat !== undefined
  const kind = event?.kind ?? view.items.find((i) => i.option_group_id === group!.id)?.kind ?? 'activity'
  const stay = event ? event.kind === 'lodging' : false
  const free = view.items.filter((i) => !i.option_group_id && !i.fork_id && i.id !== event?.id && i.kind !== 'flight' && (i.kind === 'lodging') === stay && (!i.day || (i.plan === 'B' && i.day === event?.day)))
  const old = view.items.find((i) => i.id === saved)
  const near = event && hasPosition(event) ? { lat: event.lat, lng: event.lng } : nearOn(event?.day ?? group?.day ?? '', view.items, view.cities)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (await save(async () => {
      const made = event ? await supabase.rpc('backup_group', { p_item: event.id }) : { data: group!.id, error: null }
      if (made.error) return made
      const about = { option_group_id: made.data as string, backup_reason: reason.trim() || null }
      if (saved) return supabase.from('items').update({ ...about, day: null, plan: 'A' }).eq('id', saved)
      const title = (placed && name.trim()) || place.title
      const renamed = title !== place.title
      return supabase.from('items').insert({
        ...about, day: null, trip_id: view.trip.id, kind, city_id: event?.city_id ?? null, title, ...(renamed ? { place_name: place.title } : {}),
        address: (renamed && place.address ? fullAddress(place.title, place.address) : place.address?.slice(0, 300)) ?? null, lat: place.lat ?? null, lng: place.lng ?? null, url: place.url ?? null,
      })
    })) onSaved()
  }
  return (
    <Sheet title={event ? 'Add backup' : 'Add an option'} onClose={onClose}>
      {finding ? <>
        <FindPlace start={place.title} icon="pin" placeholder="Place, or paste a link" near={near} city={cityFor(event?.day ?? group?.day ?? '', view.cities)}
          onFound={(found) => { setPlace((old) => ({ ...found, url: found.url ?? old.url })); setName(found.title); setSaved(''); setFinding(false) }} />
        {free.length > 0 && <Pick label="Or a saved place" value="" onChange={(v) => { if (v) { setSaved(v); setFinding(false) } }}
          options={[['', 'Choose'], ...free.map((i) => [i.id, i.title] as const)]} />}
      </> : <form onSubmit={(e) => void submit(e)}>
        <fieldset className="bare" disabled={busy}>
          <Chosen icon={old ? eventIcon(old) : kind} title={old?.title ?? place.title} note={old ? old.address : place.address} onChange={() => setFinding(true)} />
          {placed && !old && <NameRow value={name} place={place.title} onChange={setName} />}
          <ReasonPick label="Use it" value={reason} onChange={setReason} />
        </fieldset>
        {error && <p role="alert" className="error">{error}</p>}
        <Actions><button className="primary" disabled={busy}>{busy ? 'Saving…' : event ? 'Save backup' : 'Save option'}</button></Actions>
      </form>}
    </Sheet>
  )
}

// When to use a backup or a plan B: one of the usual reasons, or your own words.
export function ReasonPick({ label, value, disabled, onChange }: { label: string; value: string; disabled?: boolean; onChange: (reason: string) => void }) {
  const [own, setOwn] = useState<string | null>(null)
  const list = value && !REASONS.includes(value) ? [...REASONS, value] : REASONS
  if (own !== null) return <Ask label={label}><TextPill label={label} autoFocus size={16} maxLength={80} placeholder="If the line is long" value={own} disabled={disabled}
    onChange={(e) => setOwn(e.target.value)} onBlur={() => { onChange(own.trim()); setOwn(null) }}
    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }} /></Ask>
  return <Pick label={label} value={value || 'any'} disabled={disabled} onChange={(v) => (v === 'own' ? setOwn('') : onChange(v === 'any' ? '' : v))}
    options={[['any', 'Any time'], ...list.map((r) => [r, r] as const), ['own', 'Something else']]} />
}

// A saved Plan B item belongs to a day, not an event. Naming its event makes it a backup.
export function BackupFor({ item, view, onDone }: { item: Item; view: TripView; onDone: () => void }) {
  const { busy, error, save } = useSave()
  const events = sortDay(view.items.filter((i) => i.day === item.day && i.plan === 'A' && i.kind !== 'flight' && i.kind !== 'note' && !isRide(i) && (i.kind === 'lodging') === (item.kind === 'lodging')))
  if (!view.canEdit || item.plan !== 'B' || !item.day || item.fork_id || item.option_group_id || item.kind === 'flight' || !events.length) return null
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
      <li key={group.id}><button onClick={() => setOpen(group.id)}><Badge name={eventIcon(options[0]!)} />
        <span className="name">{choiceName(options)}<small>{options.length > 1 ? `${options.length} to pick from` : 'Tap to put it on a day'}</small></span>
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
  if (adding) return <AddBackup view={view} group={group} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); view.reload() }} />
  return (
    <Sheet title={options.length > 1 ? 'Pick one' : choiceName(options)} onClose={onClose}>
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
      {view.canEdit && <>{options.length > 1 && <p className="hint">The one you pick goes on that day. The rest become its backups.</p>}
          <div className="cardlinks"><button className="more" onClick={() => setAdding(true)}>Add an option</button>
            <button className="more quiet" disabled={busy} onClick={() => void remove()}>{deleting ? 'Tap again to split them up' : 'Keep as separate places'}</button></div></>}
    </Sheet>
  )
}

