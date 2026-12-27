import { useState, type FormEvent } from 'react'
import { directionsUrl } from '../maps/routes'
import { Sheet } from '../Sheet'
import { supabase, type Flight, type Item, type OptionGroup, type TravelMode } from '../supabase'
import { clock, shortDay } from '../time'
import { asLink, field, useSave } from '../tools/live'
import { linkName } from './links'
import { bufferOf, curb, rideStart, shiftDay, stayOn, type End } from './schedule'
import { length, price, RideBadge } from './Timeline'
import type { TripView } from './view'

const rides: [TravelMode, string][] = [['taxi', 'Taxi or Uber'], ['transit', 'Transit'], ['train', 'Train'], ['shuttle', 'Shuttle'], ['drive', 'Drive']]
const steps = [15, 30, 45, 60, 90, 120, 150, 180, 240]

// The ways to get to or from one flight's airport, side by side. Picking one puts
// it on the schedule at the time that fits the flight.
export function RideSheet({ view, flight, end, group, onChanged, onClose }: {
  view: TripView; flight: Flight; end: End; group?: OptionGroup; onChanged: () => void; onClose: () => void
}) {
  const { busy, error, save } = useSave()
  const [editing, setEditing] = useState<Item | 'new' | null>(null)
  const [deleting, setDeleting] = useState('')
  const toAirport = end === 'to_airport'
  const code = toAirport ? flight.from_airport : flight.to_airport
  const buffer = bufferOf(flight, end, group)
  const at = curb(flight, end, group)
  const options = group ? view.items.filter((i) => i.option_group_id === group.id) : []
  const chosen = options.find((i) => i.id === group?.chosen_item_id)
  const stay = stayOn(view.items, toAirport ? shiftDay(at.day, -1) : at.day)
  const place = stay?.address ?? null
  const done = () => { onChanged(); view.reload() }

  // Google Maps fills a missing start with where you are now.
  const maps = (mode: TravelMode) => {
    const airport = { title: '', address: `${code} airport` }
    const other = { title: '', address: place }
    const url = new URL(directionsUrl(toAirport ? [other, airport] : [airport, other], mode))
    for (const k of ['origin', 'destination']) if (!url.searchParams.get(k)) url.searchParams.delete(k)
    return url.toString()
  }

  async function ensureGroup(minutes = buffer) {
    if (group) return { id: group.id, error: null }
    const id = crypto.randomUUID()
    const { error } = await supabase.from('option_groups').insert({
      id, trip_id: view.trip.id, title: toAirport ? `Getting to ${code}` : `Getting from ${code}`, flight_item_id: flight.item_id, leg: end, buffer_minutes: minutes,
    })
    return { id, error }
  }
  // The chosen ride's start follows from its length and the flight.
  async function pickRide(id: string, item: { id: string; travel_minutes: number | null }, minutes = buffer) {
    const start = rideStart(flight, end, item.travel_minutes ?? 0, { buffer_minutes: minutes } as OptionGroup)
    const moved = await supabase.from('option_groups').update({ day: start.day, start_time: start.time, buffer_minutes: minutes }).eq('id', id)
    return moved.error ? moved : supabase.rpc('choose_option', { p_group: id, p_item: item.id })
  }
  async function changeBuffer(minutes: number) {
    if (await save(async () => {
      if (group && chosen) return pickRide(group.id, chosen, minutes)
      if (group) return supabase.from('option_groups').update({ buffer_minutes: minutes }).eq('id', group.id)
      return ensureGroup(minutes)
    })) done()
  }
  async function remove(item: Item) {
    if (deleting !== item.id) return setDeleting(item.id)
    if (await save(() => supabase.from('items').delete().eq('id', item.id))) done()
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const mode = field(f, 'mode') as TravelMode
    const cost = field(f, 'cost')
    const old = editing === 'new' ? undefined : editing!
    const label = rides.find(([m]) => m === mode)![1]
    const row = {
      title: `${label} ${toAirport ? 'to' : 'from'} ${code}`, travel_mode: mode, travel_minutes: Number(field(f, 'minutes')),
      cost_per_person: cost ? Number(cost) : null, currency: cost ? field(f, 'currency').toUpperCase() : null, cost_estimated: Boolean(cost) && f.has('estimated'),
      url: field(f, 'url') ? asLink(field(f, 'url')) : null, notes: field(f, 'notes') || null,
    }
    if (await save(async () => {
      if (old) {
        const changed = await supabase.from('items').update(row).eq('id', old.id)
        return changed.error || old.id !== chosen?.id ? changed : pickRide(group!.id, { id: old.id, travel_minutes: row.travel_minutes })
      }
      const made = await ensureGroup()
      if (made.error) return made
      return supabase.from('items').insert({ ...row, trip_id: view.trip.id, kind: 'transport', option_group_id: made.id, address: toAirport ? `${code} airport` : place })
    })) { setEditing(null); done() }
  }

  const old = editing && editing !== 'new' ? editing : undefined
  return (
    <Sheet title={toAirport ? `Getting to ${code}` : `Getting from ${code}`} onClose={onClose}>
      <p className="lead">{toAirport ? `Be at ${code} by ${clock(at.time)} on ${shortDay(at.day)}.` : `Out of ${code} around ${clock(at.time)} on ${shortDay(at.day)}.`}</p>
      <label className="buffer">{toAirport ? 'How long before the flight' : 'Time for passport control and bags'}
        <select value={buffer} disabled={busy || !view.canEdit} onChange={(e) => void changeBuffer(Number(e.target.value))}>
          {[...new Set([...steps, buffer])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{length(m)}</option>)}</select>
        <small>{toAirport ? 'A typical guess. Your airline says how early it wants you there.' : 'A typical guess. Lines vary a lot by airport and time of day.'}</small></label>

      {options.length > 0 && <ul className="rows rides">{[...options].sort((a, b) => (a.travel_minutes ?? 0) - (b.travel_minutes ?? 0)).map((i) => {
        const start = rideStart(flight, end, i.travel_minutes ?? 0, group)
        const picked = i.id === chosen?.id
        return <li key={i.id}><RideBadge mode={i.travel_mode ?? 'taxi'} />
          <span className="name">{i.title}<small>{[length(i.travel_minutes ?? 0), price(i), toAirport && `leave by ${clock(start.time)}`].filter(Boolean).join(' · ')}</small></span>
          {picked ? <span className="chosen">Picked</span> : view.canEdit && <button disabled={busy} aria-label={`Pick ${i.title}`} onClick={() => void save(() => pickRide(group!.id, i)).then((ok) => ok && done())}>Pick</button>}
          {i.notes && <p className="ridenote">{i.notes}</p>}
          <div className="ridelinks">
            <a href={maps(i.travel_mode ?? 'taxi')} target="_blank" rel="noopener noreferrer">Google Maps</a>
            {i.url && <a href={i.url} target="_blank" rel="noopener noreferrer">{linkName(i.url)}</a>}
            {view.canEdit && <><button onClick={() => setEditing(i)}>Edit</button>
              <button disabled={busy} onClick={() => void remove(i)}>{deleting === i.id ? 'Tap again to delete' : 'Delete'}</button></>}
          </div></li>
      })}</ul>}

      {!editing && <>
        <h3 className="over">{options.length ? 'Add another' : 'Check a way there'}</h3>
        <ul className="rows rides">{rides.filter(([m]) => !options.some((i) => i.travel_mode === m)).map(([m, l]) => (
          <li key={m}><RideBadge mode={m} /><span className="name">{l}</span>
            <a className="pillbutton" href={maps(m)} target="_blank" rel="noopener noreferrer" aria-label={`Look up ${l} in Google Maps`}>Look up</a></li>))}</ul>
        <p className="hint">Google Maps shows how long each takes. Fares and times here are what you type in, not live.</p>
        <div className="actions"><button className="primary" onClick={() => setEditing('new')}>Add an option</button></div></>}

      {editing && <form key={old?.id ?? 'new'} onSubmit={(e) => void submit(e)}>
        <fieldset disabled={busy}>
          <label>How<select name="mode" defaultValue={old?.travel_mode ?? rides.find(([m]) => !options.some((i) => i.travel_mode === m))?.[0]}>{rides.map(([m, l]) => <option key={m} value={m}>{l}</option>)}</select></label>
          <label>Minutes<input name="minutes" type="number" inputMode="numeric" required min="1" max="1440" step="1" defaultValue={old?.travel_minutes ?? ''} /></label>
          <label>Cost per person<input name="cost" type="number" inputMode="decimal" min="0" max="99999999" step="0.01" defaultValue={old?.cost_per_person ?? ''} /></label>
          <label>Currency<input name="currency" pattern="[A-Za-z]{3}" title="Three letters, such as EUR" required defaultValue={old?.currency ?? view.trip.home_currency} /></label>
          <label className="wide check"><input type="checkbox" name="estimated" defaultChecked={old ? old.cost_estimated : true} />The cost is a rough guess</label>
          <label className="wide">Link<input name="url" inputMode="url" maxLength={1990} pattern="\S+" title="A web address without spaces" defaultValue={old?.url ?? ''} /></label>
          <label className="wide">Notes<textarea name="notes" rows={2} maxLength={5000} defaultValue={old?.notes ?? ''} /></label>
        </fieldset>
        <div className="actions"><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save option'}</button>
          <button type="button" disabled={busy} onClick={() => setEditing(null)}>Cancel</button></div>
      </form>}
      {error && <p role="alert" className="error">{error}</p>}
    </Sheet>
  )
}
