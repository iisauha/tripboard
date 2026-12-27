import { useState, type FormEvent } from 'react'
import { PlacePicker } from '../maps/PlacePicker'
import { hasPosition } from '../maps/routes'
import { Sheet } from '../Sheet'
import { supabase, type Flight, type Item, type OptionGroup, type TravelMode } from '../supabase'
import { clock, shortDay } from '../time'
import { AttachmentsSection } from '../tools/Attachments'
import { Bookings } from '../tools/Bookings'
import { asLink, field, useSave } from '../tools/live'
import { linkName } from './links'
import { bufferOf, curb, rideAirport, rideModes, ridePlace, rideStart, rideUrl, type End, type Place } from './schedule'
import { Choice, More, useChoice } from './Choice'
import { length, price } from './Timeline'
import type { TripView } from './view'

const steps = [15, 30, 45, 60, 90, 120, 150, 180, 240]

// How to get to or from one flight's airport: one list for how, one for where. Picking a ride
// puts it on the itinerary right away. Everything else waits under More.
export function RideSheet({ view, flight, end, group, onChanged, onClose }: {
  view: TripView; flight: Flight; end: End; group?: OptionGroup; onChanged: () => Promise<void>; onClose: () => void
}) {
  const { busy, error, save: write } = useSave()
  const [moving, setMoving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const toAirport = end === 'to_airport'
  const code = rideAirport(flight, end)
  const buffer = bufferOf(flight, end, group)
  const at = curb(flight, end, group)
  const options = group ? view.items.filter((i) => i.option_group_id === group.id) : []
  const chosen = options.find((i) => i.id === group?.chosen_item_id)
  const place = ridePlace(view.items, flight, end, group)
  const usual = ridePlace(view.items, flight, end)
  const stays = view.items.filter((i) => i.kind === 'lodging' && i.id !== usual?.stay?.id && (i.address || hasPosition(i)))
  // A ride is listed by its mode. Only a second one of the same mode, or one without, needs its id.
  const keyOf = (item: Item) => item.travel_mode && options.find((o) => o.travel_mode === item.travel_mode) === item ? item.travel_mode : item.id
  const [how, setHow] = useChoice(chosen ? keyOf(chosen) : '')
  const picked = group?.place_title ? stays.find((s) => s.title === group.place_title && s.address === (group.place_address ?? null))?.id ?? 'picked' : 'stay'
  const [where, setWhere] = useChoice(picked)
  // Busy until the new state is here. A second choice made on the old one would add things twice.
  const save = (work: () => PromiseLike<{ error: unknown }>) => write(async () => {
    const result = await work()
    if (!result.error) await Promise.allSettled([onChanged(), view.reload()])
    return result
  })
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
  async function addRide(mode: TravelMode) {
    const made = await ensureGroup()
    if (made.error) return made
    const id = crypto.randomUUID()
    const added = await supabase.from('items').insert({
      id, trip_id: view.trip.id, kind: 'transport', option_group_id: made.id, travel_mode: mode, ...arrives(place),
      title: `${rideModes.find(([m]) => m === mode)![1]} ${toAirport ? 'to' : 'from'} ${code}`,
    })
    return added.error ? added : pickRide(made.id, { id, travel_minutes: null })
  }
  async function pick(key: string) {
    const item = options.find((o) => keyOf(o) === key)
    setHow(key)
    if (!await save(() => (item ? pickRide(group!.id, item) : addRide(key as TravelMode)))) setHow(null)
  }
  async function changeBuffer(minutes: number) {
    await save(() => (group && chosen ? pickRide(group.id, chosen, minutes) : ensureGroup({ buffer_minutes: minutes })))
  }
  async function changePlace(p: Place | null) {
    const saved = await save(async () => {
      const made = await ensureGroup({ place_title: p?.title.slice(0, 200) ?? null, place_address: p?.address?.slice(0, 300) || null, place_lat: p?.lat ?? null, place_lng: p?.lng ?? null })
      if (made.error || toAirport || !options.length) return made
      return supabase.from('items').update(arrives(p ?? ridePlace(view.items, flight, end))).eq('option_group_id', made.id)
    })
    if (!saved) return setWhere(null)
    setMoving(false)
  }
  function go(key: string) {
    if (key === 'other') return setMoving(true)
    setMoving(false)
    if (key === picked) return
    setWhere(key)
    void changePlace(key === 'stay' ? null : stays.find((s) => s.id === key)!)
  }
  async function remove(item: Item) {
    if (!deleting) return setDeleting(true)
    if (await save(() => supabase.from('items').delete().eq('id', item.id))) { setHow(null); setDeleting(false) }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const cost = field(f, 'cost')
    const minutes = field(f, 'minutes') ? Number(field(f, 'minutes')) : null
    await save(async () => {
      const changed = await supabase.from('items').update({
        travel_minutes: minutes, cost_per_person: cost ? Number(cost) : null, currency: cost ? field(f, 'currency').toUpperCase() : null, cost_estimated: Boolean(cost) && f.has('estimated'),
        url: field(f, 'url') ? asLink(field(f, 'url')) : null, notes: field(f, 'notes') || null,
      }).eq('id', chosen!.id)
      return changed.error ? changed : pickRide(group!.id, { id: chosen!.id, travel_minutes: minutes })
    })
  }

  const rideName = (item: Item) => rideModes.find(([m]) => m === item.travel_mode)?.[1] ?? item.title
  const nameOf = (item: Item) => [rideName(item), item.travel_minutes !== null && length(item.travel_minutes), price(item)].filter(Boolean).join(', ')
  const maps = rideUrl(flight, end, place, chosen?.travel_mode ?? 'taxi')
  const start = toAirport && chosen?.travel_minutes ? rideStart(flight, end, chosen.travel_minutes, group) : null
  const facts = chosen && [chosen.travel_minutes !== null && length(chosen.travel_minutes), price(chosen), start && `leave by ${clock(start.time)}`].filter(Boolean).join(' · ')
  return (
    <Sheet title={toAirport ? `Getting to ${code}` : `Getting from ${code}`} onClose={onClose}>
      <p className="lead">{toAirport ? `Be at ${code} by ${clock(at.time)} on ${shortDay(at.day)}.` : `Out of ${code} around ${clock(at.time)} on ${shortDay(at.day)}.`}</p>
      <div className="going">
        <Choice label="By" value={how} disabled={busy || !view.canEdit} onChange={(v) => void pick(v)}>
          <option value="" disabled>{view.canEdit ? 'Choose a ride' : 'Not picked yet'}</option>
          {options.map((o) => <option key={o.id} value={keyOf(o)}>{o === chosen ? rideName(o) : nameOf(o)}</option>)}
          {rideModes.filter(([m]) => !options.some((o) => o.travel_mode === m)).map(([m, label]) => <option key={m} value={m}>{label}</option>)}
        </Choice>
        <Choice label={toAirport ? 'From' : 'To'} value={moving ? 'other' : where} disabled={busy || !view.canEdit} onChange={go}>
          <option value="stay">{usual?.title ?? "That day's stay, none yet"}</option>
          {picked === 'picked' && <option value="picked">{place!.title}</option>}
          {stays.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          <option value="other">Another place…</option>
        </Choice>
      </div>
      {moving && <PlacePicker near={view.items.find(hasPosition)} onPick={(p) => {
        if (p.lat !== undefined && p.lng !== undefined) void changePlace({ title: p.title || p.address || 'Pinned spot', address: p.address ?? null, lat: p.lat, lng: p.lng })
      }} />}
      <div className="waylinks">
        {facts && <span>{facts}</span>}
        {maps && !moving && <a href={maps} target="_blank" rel="noopener noreferrer">Google Maps</a>}
        {chosen?.url && <a href={chosen.url} target="_blank" rel="noopener noreferrer">{linkName(chosen.url)}</a>}
        {place && !maps && !moving && <span>No address yet, so Google Maps can't find it.</span>}
        {place?.stay && !maps && !moving && view.canEdit && <button onClick={() => view.open({ sheet: 'item', kind: 'lodging', item: place.stay! })}>Add address</button>}
      </div>
      {chosen?.notes && <p className="notes">{chosen.notes}</p>}
      {error && <p role="alert" className="error">{error}</p>}

      <More label={chosen ? 'Time, cost and notes' : 'More'}>
        <label className="buffer">{toAirport ? 'How long before the flight' : 'Time for passport control and bags'}
          <select value={buffer} disabled={busy || !view.canEdit} onChange={(e) => void changeBuffer(Number(e.target.value))}>
            {[...new Set([...steps, buffer])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{length(m)}</option>)}</select>
          <small>{toAirport ? 'A typical guess. Your airline says how early it wants you there.' : 'A typical guess. Lines vary a lot by airport and time of day.'}</small></label>
        {chosen && view.canEdit && <form key={chosen.id} onSubmit={(e) => void submit(e)}>
          <fieldset disabled={busy}>
            <label>Minutes<input name="minutes" type="number" inputMode="numeric" min="1" max="1440" step="1" defaultValue={chosen.travel_minutes ?? ''} /></label>
            <label>Cost per person<input name="cost" type="number" inputMode="decimal" min="0" max="99999999" step="0.01" defaultValue={chosen.cost_per_person ?? ''} /></label>
            <label className="wide">Currency<input name="currency" pattern="[A-Za-z]{3}" title="Three letters, such as EUR" required defaultValue={chosen.currency ?? view.trip.home_currency} /></label>
            <label className="wide check"><input type="checkbox" name="estimated" defaultChecked={chosen.cost_per_person != null ? chosen.cost_estimated : true} />The cost is a rough guess</label>
            <label className="wide">Link<input name="url" inputMode="url" maxLength={1990} pattern="\S+" title="A web address without spaces" defaultValue={chosen.url ?? ''} /></label>
            <label className="wide">Notes<textarea name="notes" rows={2} maxLength={5000} defaultValue={chosen.notes ?? ''} /></label>
          </fieldset>
          <div className="actions"><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
            <button type="button" disabled={busy} onClick={() => void remove(chosen)}>{deleting ? 'Tap again to remove' : 'Remove ride'}</button></div>
        </form>}
        {chosen && <Bookings key={chosen.id} item={chosen} view={view} />}
        {chosen && <AttachmentsSection itemId={chosen.id} view={view} />}
      </More>
      <div className="editbar"><button className="primary" onClick={onClose}>Done</button></div>
    </Sheet>
  )
}
