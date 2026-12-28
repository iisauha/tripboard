import { useState } from 'react'
import { Actions, Delete, Pick } from '../Form'
import { hasPosition } from '../maps/routes'
import { Sheet } from '../Sheet'
import { supabase, type Flight, type OptionGroup, type TravelMode } from '../supabase'
import { clock, dayAndDate } from '../time'
import { useSave } from '../tools/live'
import { ItemBits, ItemLines } from './ItemExtras'
import { addRide, ensureGroup, pickRide, saveRidePlace, type RideOf } from './rides'
import { bufferOf, curb, rideAirport, ridePlace, rideTitle, rideUrl, type End, type Place } from './schedule'
import { length } from './Timeline'
import { modeName, modeOptions } from './travel'
import { Finder } from './TravelSheet'
import type { TripView } from './view'

const steps = [15, 30, 45, 60, 90, 120, 150, 180, 240]

// How to get to or from one flight's airport. It asks the same things as any other travel, only
// the flight already says where one end is and when to be there.
export function RideSheet({ view, flight, end, group, onChanged, onClose }: {
  view: TripView; flight: Flight; end: End; group?: OptionGroup; onChanged: () => Promise<void>; onClose: () => void
}) {
  const { busy, error, save: write } = useSave()
  const [mode, setMode] = useState<TravelMode>('taxi')
  const [finding, setFinding] = useState(false)
  const ride: RideOf = { view, flight, end, group }
  const toAirport = end === 'to_airport'
  const code = rideAirport(flight, end)
  const buffer = bufferOf(flight, end, group)
  const at = curb(flight, end, group)
  const options = group ? view.items.filter((i) => i.option_group_id === group.id) : []
  const chosen = options.find((i) => i.id === group?.chosen_item_id)
  const place = ridePlace(view.items, flight, end, group)
  const usual = ridePlace(view.items, flight, end)
  const stays = view.items.filter((i) => i.kind === 'lodging' && i.id !== usual?.stay?.id && (i.address || hasPosition(i)))
  const picked = group?.place_title ? stays.find((s) => s.title === group.place_title && s.address === (group.place_address ?? null))?.id ?? 'picked' : 'stay'
  const maps = rideUrl(flight, end, place, chosen?.travel_mode ?? mode)
  const locked = busy || !view.canEdit

  // Busy until the new state is here. A second choice made on the old one would add things twice.
  const save = (work: () => PromiseLike<{ error: unknown }>) => write(async () => {
    const result = await work()
    if (!result.error) await Promise.allSettled([onChanged(), view.reload()])
    return result
  })
  // One saved earlier for the same way of going keeps its files.
  function choose(m: TravelMode) {
    if (!chosen) return setMode(m)
    const old = options.find((o) => o.travel_mode === m)
    void save(() => (old ? pickRide(ride, group!.id, old) : addRide({ ...ride, mode: m, place })))
  }
  const add = () => {
    const old = options.find((o) => o.travel_mode === mode)
    return save(() => (old ? pickRide(ride, group!.id, old) : addRide({ ...ride, mode, place })))
  }
  async function goTo(p: Place | null) {
    if (await save(() => saveRidePlace(ride, p, usual))) setFinding(false)
  }
  function go(key: string) {
    if (key === 'other') return setFinding(true)
    setFinding(false)
    if (key !== picked) void goTo(key === 'stay' ? null : stays.find((s) => s.id === key)!)
  }
  return (
    <Sheet title={chosen && group ? rideTitle(chosen, { flight, end, group, place }) : toAirport ? `Getting to ${code}` : `Getting from ${code}`} onClose={onClose}>
      <p className="under">{toAirport ? `Be there by ${clock(at.time)}, ${dayAndDate(at.day)}` : `Out around ${clock(at.time)}, ${dayAndDate(at.day)}`}</p>
      {view.canEdit || chosen ? <Pick label="How" value={chosen ? chosen.travel_mode ?? '' : mode} disabled={locked} options={modeOptions(chosen?.travel_mode)} onChange={(m) => choose(m as TravelMode)} /> : null}
      <Pick label={toAirport ? 'From' : 'Where to'} value={finding ? 'other' : picked} disabled={locked} onChange={go} options={[
        ['stay', usual ? `${usual.title}, your stay` : "That day's stay, none yet", usual?.title ?? 'Your stay'],
        ...(picked === 'picked' ? [['picked', place!.title] as const] : []),
        ...stays.map((s) => [s.id, s.title] as const), ['other', 'Another place'],
      ]} />
      {finding && <Finder view={view} onFound={(s) => void goTo(s)} />}
      <Pick label={toAirport ? 'Be there' : 'Leave'} value={String(buffer)} disabled={locked}
        options={[...new Set([...steps, buffer])].sort((a, b) => a - b).map((m) => [String(m), `${length(m)} ${toAirport ? 'before' : 'after landing'}`] as const)}
        onChange={(m) => void save(() => (group && chosen ? pickRide(ride, group.id, chosen, Number(m)) : ensureGroup(ride, { buffer_minutes: Number(m) })))} />
      {chosen && <ItemLines item={chosen} view={view} />}
      {error && <p role="alert" className="error">{error}</p>}
      {chosen && <ItemBits item={chosen} view={view} details={false} />}
      <Actions>
        {!chosen && view.canEdit ? <button className="primary" disabled={busy} onClick={() => void add()}>{busy ? 'Saving…' : `Add ${modeName(mode).toLowerCase()}`}</button>
          : maps ? <a className="button primary" href={maps} target="_blank" rel="noopener noreferrer">Open Google Maps</a>
          : place?.stay && view.canEdit && <button className="primary" onClick={() => view.open({ sheet: 'item', kind: 'lodging', item: place.stay! })}>Add address to {place.title}</button>}
        {chosen && view.canEdit && <Delete disabled={busy} onDelete={() => void save(() => supabase.from('items').delete().eq('id', chosen.id)).then((ok) => ok && onClose())} />}
      </Actions>
    </Sheet>
  )
}
