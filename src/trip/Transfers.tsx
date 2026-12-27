import { useState, type FormEvent } from 'react'
import { Badge } from '../Icon'
import { PlacePicker } from '../maps/PlacePicker'
import { hasPosition } from '../maps/routes'
import { Sheet } from '../Sheet'
import { supabase, type Flight, type Item, type OptionGroup, type TravelMode } from '../supabase'
import { clock, shortDay } from '../time'
import { asLink, field, useSave } from '../tools/live'
import { linkName } from './links'
import { bufferOf, curb, rideAirport, rideModes, ridePlace, rideStart, rideUrl, type End, type Place } from './schedule'
import { length, price, RideBadge } from './Timeline'
import type { TripView } from './view'

const steps = [15, 30, 45, 60, 90, 120, 150, 180, 240]

// The ways to get to or from one flight's airport. Picking one puts it on the itinerary
// right away. How long it takes and what it costs can follow.
export function RideSheet({ view, flight, end, group, onChanged, onClose }: {
  view: TripView; flight: Flight; end: End; group?: OptionGroup; onChanged: () => void; onClose: () => void
}) {
  const { busy, error, save } = useSave()
  const [editing, setEditing] = useState<{ mode: TravelMode; item?: Item } | null>(null)
  const [moving, setMoving] = useState(false)
  const [deleting, setDeleting] = useState('')
  const toAirport = end === 'to_airport'
  const code = rideAirport(flight, end)
  const buffer = bufferOf(flight, end, group)
  const at = curb(flight, end, group)
  const options = group ? view.items.filter((i) => i.option_group_id === group.id) : []
  const chosen = options.find((i) => i.id === group?.chosen_item_id)
  const place = ridePlace(view.items, flight, end, group)
  const found = rideUrl(flight, end, place, 'taxi') !== null
  const stays = view.items.filter((i) => i.kind === 'lodging' && i.id !== place?.stay?.id && (i.address || hasPosition(i)))
  const done = () => { onChanged(); view.reload() }
  // Where a ride item sits on the map: the place it arrives at.
  const arrives = (p: Place | undefined) => toAirport ? { address: `${code} airport` } : { address: p?.address ?? null, lat: p?.lat ?? null, lng: p?.lng ?? null }

  async function ensureGroup(more: Partial<OptionGroup> = {}) {
    if (group) return { id: group.id, error: Object.keys(more).length ? (await supabase.from('option_groups').update(more).eq('id', group.id)).error : null }
    const id = crypto.randomUUID()
    const { error } = await supabase.from('option_groups').insert({
      id, trip_id: view.trip.id, title: toAirport ? `Getting to ${code}` : `Getting from ${code}`, flight_item_id: flight.item_id, leg: end, buffer_minutes: buffer, ...more,
    })
    return { id, error }
  }
  // The picked ride's start follows from its length and the flight.
  async function pickRide(id: string, item: { id: string; travel_minutes: number | null }, minutes = buffer) {
    const start = rideStart(flight, end, item.travel_minutes ?? 0, { buffer_minutes: minutes } as OptionGroup)
    const moved = await supabase.from('option_groups').update({ day: start.day, start_time: start.time, buffer_minutes: minutes }).eq('id', id)
    return moved.error ? moved : supabase.rpc('choose_option', { p_group: id, p_item: item.id })
  }
  async function addRide(mode: TravelMode, details: object = {}, minutes: number | null = null) {
    const made = await ensureGroup()
    if (made.error) return made
    const id = crypto.randomUUID()
    const added = await supabase.from('items').insert({
      id, trip_id: view.trip.id, kind: 'transport', option_group_id: made.id, travel_mode: mode, travel_minutes: minutes, ...arrives(place),
      title: `${rideModes.find(([m]) => m === mode)![1]} ${toAirport ? 'to' : 'from'} ${code}`, ...details,
    })
    // The first one added is the one to take, until someone picks another.
    return added.error || (chosen && Object.keys(details).length) ? added : pickRide(made.id, { id, travel_minutes: minutes })
  }
  async function pick(mode: TravelMode, item?: Item) {
    if (await save(() => (item ? pickRide(group!.id, item) : addRide(mode)))) done()
  }
  async function changeBuffer(minutes: number) {
    if (await save(() => (group && chosen ? pickRide(group.id, chosen, minutes) : ensureGroup({ buffer_minutes: minutes })))) done()
  }
  async function changePlace(p: Place | null) {
    if (await save(async () => {
      const made = await ensureGroup({ place_title: p?.title.slice(0, 200) ?? null, place_address: p?.address?.slice(0, 300) || null, place_lat: p?.lat ?? null, place_lng: p?.lng ?? null })
      if (made.error || toAirport || !options.length) return made
      return supabase.from('items').update(arrives(p ?? ridePlace(view.items, flight, end))).eq('option_group_id', made.id)
    })) { setMoving(false); done() }
  }
  async function remove(item: Item) {
    if (deleting !== item.id) return setDeleting(item.id)
    if (await save(() => supabase.from('items').delete().eq('id', item.id))) done()
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const cost = field(f, 'cost')
    const { mode, item } = editing!
    const minutes = field(f, 'minutes') ? Number(field(f, 'minutes')) : null
    const row = {
      cost_per_person: cost ? Number(cost) : null, currency: cost ? field(f, 'currency').toUpperCase() : null, cost_estimated: Boolean(cost) && f.has('estimated'),
      url: field(f, 'url') ? asLink(field(f, 'url')) : null, notes: field(f, 'notes') || null,
    }
    if (await save(async () => {
      if (!item) return addRide(mode, row, minutes)
      const changed = await supabase.from('items').update({ ...row, travel_minutes: minutes }).eq('id', item.id)
      return changed.error || item.id !== chosen?.id ? changed : pickRide(group!.id, { id: item.id, travel_minutes: minutes })
    })) { setEditing(null); done() }
  }

  const rows = [...options.map((item) => ({ mode: item.travel_mode ?? 'taxi' as TravelMode, item: item as Item | undefined })),
    ...(view.canEdit ? rideModes.filter(([m]) => !options.some((i) => i.travel_mode === m)).map(([mode]) => ({ mode, item: undefined })) : [])]
  const old = editing?.item
  return (
    <Sheet title={toAirport ? `Getting to ${code}` : `Getting from ${code}`} onClose={onClose}>
      <p className="lead">{toAirport ? `Be at ${code} by ${clock(at.time)} on ${shortDay(at.day)}.` : `Out of ${code} around ${clock(at.time)} on ${shortDay(at.day)}.`}</p>

      <h3 className="over">{toAirport ? 'Leaving from' : 'Going to'}</h3>
      {place && <div className="rideplace"><Badge name={place.stay ? 'lodging' : 'pin'} />
        <span className="name">{place.title}<small>{found ? place.address ?? 'Pinned on the map' : 'No address yet, so Google Maps can\'t find it'}</small></span>
        {view.canEdit && !found && place.stay && <button onClick={() => view.open({ sheet: 'item', kind: 'lodging', item: place.stay! })}>Add address</button>}
        {view.canEdit && found && !moving && <button disabled={busy} onClick={() => setMoving(true)}>Change</button>}</div>}
      {!place && !view.canEdit && <p className="hint">Nobody has said yet.</p>}
      {view.canEdit && (moving || !place || !found) && <div className="rideplaces">
        {group?.place_title && <button disabled={busy} onClick={() => void changePlace(null)}>Use that day's stay</button>}
        {stays.map((s) => <button key={s.id} disabled={busy} onClick={() => void changePlace(s)}>{s.title}</button>)}
        <PlacePicker near={view.items.find(hasPosition)} onPick={(p) => {
          if (p.lat !== undefined && p.lng !== undefined) void changePlace({ title: p.title || p.address || 'Pinned spot', address: p.address ?? null, lat: p.lat, lng: p.lng })
        }} />
        {moving && <button className="more" onClick={() => setMoving(false)}>Keep {place?.title}</button>}
      </div>}

      <h3 className="over">{chosen ? 'Your ride' : 'Pick a ride'}</h3>
      <ul className="rows rides">{rows.map(({ mode, item }) => {
        const label = rideModes.find(([m]) => m === mode)?.[1] ?? item!.title
        const picked = Boolean(item) && item?.id === chosen?.id
        const maps = rideUrl(flight, end, place, mode)
        const start = item?.travel_minutes ? rideStart(flight, end, item.travel_minutes, group) : null
        const facts = item && [item.travel_minutes !== null && length(item.travel_minutes), price(item), toAirport && start && `leave by ${clock(start.time)}`].filter(Boolean).join(' · ')
        return <li key={item?.id ?? mode}><RideBadge mode={mode} />
          <span className="name">{label}{item && <small>{facts || 'No time or cost yet'}</small>}</span>
          {picked ? <span className="chosen">Picked</span> : view.canEdit && <button disabled={busy} aria-label={`Pick ${label}`} onClick={() => void pick(mode, item)}>Pick</button>}
          {item?.notes && <p className="ridenote">{item.notes}</p>}
          <div className="ridelinks">
            {maps && <a href={maps} target="_blank" rel="noopener noreferrer" aria-label={`${label} in Google Maps`}>Google Maps</a>}
            {item?.url && <a href={item.url} target="_blank" rel="noopener noreferrer">{linkName(item.url)}</a>}
            {view.canEdit && <button aria-label={`Time and cost of ${label}`} onClick={() => setEditing({ mode, item })}>{facts ? 'Edit' : 'Add time and cost'}</button>}
            {view.canEdit && item && <button disabled={busy} aria-label={`Remove ${label}`} onClick={() => void remove(item)}>{deleting === item.id ? 'Tap again to remove' : 'Remove'}</button>}
          </div>
          {editing && editing.mode === mode && editing.item?.id === item?.id && <form className="rideform" onSubmit={(e) => void submit(e)}>
            <fieldset disabled={busy}>
              <label>Minutes<input name="minutes" type="number" inputMode="numeric" min="1" max="1440" step="1" defaultValue={old?.travel_minutes ?? ''} /></label>
              <label>Cost per person<input name="cost" type="number" inputMode="decimal" min="0" max="99999999" step="0.01" defaultValue={old?.cost_per_person ?? ''} /></label>
              <label className="wide">Currency<input name="currency" pattern="[A-Za-z]{3}" title="Three letters, such as EUR" required defaultValue={old?.currency ?? view.trip.home_currency} /></label>
              <label className="wide check"><input type="checkbox" name="estimated" defaultChecked={old?.cost_per_person != null ? old.cost_estimated : true} />The cost is a rough guess</label>
              <label className="wide">Link<input name="url" inputMode="url" maxLength={1990} pattern="\S+" title="A web address without spaces" defaultValue={old?.url ?? ''} /></label>
              <label className="wide">Notes<textarea name="notes" rows={2} maxLength={5000} defaultValue={old?.notes ?? ''} /></label>
            </fieldset>
            <div className="actions"><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
              <button type="button" disabled={busy} onClick={() => setEditing(null)}>Cancel</button></div>
          </form>}</li>
      })}</ul>
      {found && <p className="hint">Google Maps shows how long each takes. Times and fares here are what you type in, not live.</p>}

      <label className="buffer">{toAirport ? 'How long before the flight' : 'Time for passport control and bags'}
        <select value={buffer} disabled={busy || !view.canEdit} onChange={(e) => void changeBuffer(Number(e.target.value))}>
          {[...new Set([...steps, buffer])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{length(m)}</option>)}</select>
        <small>{toAirport ? 'A typical guess. Your airline says how early it wants you there.' : 'A typical guess. Lines vary a lot by airport and time of day.'}</small></label>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="editbar"><button className="primary" onClick={onClose}>Done</button></div>
    </Sheet>
  )
}
