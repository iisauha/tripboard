import { useEffect, useState } from 'react'
import { Actions, Delete, Pick } from '../Form'
import { airportSpots } from '../maps/airportSpots'
import { findStop } from '../maps/places'
import { hasPosition, placeText, routeStops } from '../maps/routes'
import { Sheet } from '../Sheet'
import { supabase, type Flight, type OptionGroup, type TravelMode } from '../supabase'
import { clock, dayAndDate } from '../time'
import { useSave } from '../tools/live'
import { addedBy } from './addedBy'
import { ItemBits, ItemLines } from './ItemExtras'
import { addRide, ensureGroup, pickRide, rideGuess, saveRidePlace, setLength, type RideOf } from './rides'
import { bufferOf, curb, rideAirport, rideArrives, ridePlace, rideStart, rideTitle, rideUrl, type End, type Place } from './schedule'
import { length } from './Timeline'
import { addMode, modeOptions } from './modes'
import { fromHere } from './travel'
import { Finder } from './TravelSheet'
import type { TripView } from './view'

// Minutes after landing, or before the flight.
const waits = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 70, 80, 90, 105, 120, 135, 150, 165, 180, 210, 240, 300]
const lengths = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 75, 90, 105, 120, 150, 180, 240]
const choices = (list: number[], now: number | null) => [...new Set(now === null ? list : [...list, now])].sort((a, b) => a - b)

// Where the other end is. One with only an address is looked up, like on the day's map.
function useSpot(place: Place | undefined, code: string) {
  const text = place && !hasPosition(place) && routeStops([place]).length ? placeText(place) : ''
  const [found, setFound] = useState<{ text: string; lat: number; lng: number }>()
  useEffect(() => {
    const [lat, lng] = airportSpots[code.toUpperCase()] ?? []
    if (!text || lat === undefined || lng === undefined) return
    const ctl = new AbortController()
    findStop(text, { lat, lng }, ctl.signal).then((spot) => { if (spot && !ctl.signal.aborted) setFound({ text, ...spot }) }, () => {})
    return () => ctl.abort()
  }, [text, code])
  return place && found?.text === text && text ? { ...place, lat: found.lat, lng: found.lng } : place
}

// How to get to or from one flight's airport. It asks the same things as any other travel, only
// the flight already says where one end is and when to be there.
export function RideSheet({ view, flight, end, group, onChanged, onClose }: {
  view: TripView; flight: Flight; end: End; group?: OptionGroup; onChanged: () => Promise<void>; onClose: () => void
}) {
  const { busy, error, save: write } = useSave()
  const [mode, setMode] = useState<TravelMode>('taxi')
  const [typed, setTyped] = useState<number | null>(null)
  const [finding, setFinding] = useState(false)
  const ride: RideOf = { view, flight, end, group }
  const toAirport = end === 'to_airport'
  const code = rideAirport(flight, end)
  const buffer = bufferOf(flight, end, group)
  const options = group ? view.items.filter((i) => i.option_group_id === group.id) : []
  const chosen = options.find((i) => i.id === group?.chosen_item_id)
  const place = ridePlace(view.items, flight, end, group)
  const usual = ridePlace(view.items, flight, end)
  const stays = view.items.filter((i) => i.kind === 'lodging' && i.id !== usual?.stay?.id && (i.address || hasPosition(i)))
  const picked = group?.place_title ? stays.find((s) => (s.place_name ? [s.title, s.place_name].includes(group.place_title!) : s.title === group.place_title && s.address === (group.place_address ?? null)))?.id ?? 'picked' : 'stay'
  const maps = rideUrl(flight, end, place, chosen?.travel_mode ?? mode)
  const here = maps && fromHere(end === 'to_airport' ? { title: '', address: `${code} airport` } : place, chosen?.travel_mode ?? mode)
  const spot = useSpot(place, code)
  const guess = (m: TravelMode) => rideGuess(flight, end, spot, m)
  // The saved or picked length, or else about how long it takes.
  const known = chosen ? chosen.travel_minutes : typed
  const minutes = known ?? guess(chosen?.travel_mode ?? mode)
  const start = rideStart(flight, end, minutes ?? 0, group)
  const by = chosen && addedBy(view, chosen)
  const locked = busy || !view.canEdit

  // Busy until the new state is here. A second choice made on the old one would add things twice.
  const save = (work: () => PromiseLike<{ error: unknown }>) => write(async () => {
    const result = await work()
    if (!result.error) await Promise.allSettled([onChanged(), view.reload()])
    return result
  })
  // One saved earlier for the same way of going keeps its files.
  function choose(m: TravelMode) {
    if (chosen) return void use(m, options.find((o) => o.travel_mode === m)?.travel_minutes ?? guess(m))
    setMode(m)
    setTyped(null)
  }
  function use(m: TravelMode, long: number | null) {
    const old = options.find((o) => o.travel_mode === m)
    if (!old) return save(() => addRide({ ...ride, mode: m, place, minutes: long }))
    return save(() => (long === null || long === old.travel_minutes ? pickRide(ride, group!.id, old) : setLength(ride, group!.id, old, long)))
  }
  async function goTo(p: Place | null) {
    if (await save(() => saveRidePlace(ride, p, usual))) setFinding(false)
  }
  function go(key: string) {
    if (key === 'other') return setFinding(true)
    setFinding(false)
    setTyped(null)
    if (key !== picked) void goTo(key === 'stay' ? null : stays.find((s) => s.id === key)!)
  }
  // Picked as a time of day, kept as the wait, so it moves along when the flight does.
  const airportTime = <Pick label={toAirport ? 'Be at airport' : 'Leave airport'} value={String(buffer)} disabled={locked}
    options={choices(toAirport ? waits.slice(3) : waits, buffer).map((m) => {
      const time = clock(curb(flight, end, { ...group, buffer_minutes: m } as OptionGroup).time)!
      return [String(m), `${time}, ${m ? `${length(m)} ` : ''}${toAirport ? 'before the flight' : m ? 'after landing' : 'when you land'}`, time] as const
    })}
    onChange={(m) => void save(() => (group && chosen ? pickRide(ride, group.id, chosen, Number(m)) : ensureGroup(ride, { buffer_minutes: Number(m) })))} />
  return (
    <Sheet title={chosen && group ? rideTitle(chosen, { flight, end, group, place }) : toAirport ? `Getting to ${code}` : `Getting from ${code}`} onClose={onClose}>
      <p className="under">{dayAndDate(start.day)}{minutes !== null && `. ${toAirport ? `Leave by ${clock(start.time)}` : `You get there around ${clock(rideArrives(flight, minutes, group).time)}`}.`}{by && <span>{by}</span>}</p>
      {view.canEdit || chosen ? <Pick label="How" value={chosen ? chosen.travel_mode ?? '' : mode} disabled={locked} options={modeOptions(chosen?.travel_mode)} onChange={(m) => choose(m as TravelMode)} /> : null}
      <Pick label={toAirport ? 'From' : 'Where to'} value={finding ? 'other' : picked} disabled={locked} onChange={go} options={[
        ['stay', usual ? `${usual.title}, your stay` : "That day's stay, none yet", usual?.title ?? 'Your stay'],
        ...(picked === 'picked' ? [['picked', place!.title] as const] : []),
        ...stays.map((s) => [s.id, s.title] as const), ['other', 'Another place'],
      ]} />
      {finding && <Finder view={view} onFound={(s) => void goTo(s)} />}
      {!toAirport && airportTime}
      <Pick label="Est. travel time" value={known === null ? '' : String(known)} disabled={locked}
        options={[...(known === null ? [['', minutes === null ? 'Not set' : `About ${length(minutes)}`] as const] : []), ...choices(lengths, minutes).map((m) => [String(m), length(m)] as const)]}
        onChange={(m) => { if (!m) return; if (group && chosen) void save(() => setLength(ride, group.id, chosen, Number(m))); else setTyped(Number(m)) }} />
      {toAirport && airportTime}
      {chosen && <ItemLines item={chosen} view={view} />}
      {error && <p role="alert" className="error">{error}</p>}
      {chosen && <ItemBits item={chosen} view={view} />}
      <Actions>
        {!chosen && view.canEdit ? <button className="primary" disabled={busy} onClick={() => void use(mode, minutes)}>{busy ? 'Saving…' : addMode(mode)}</button>
          : maps ? <a className="button primary" href={maps} target="_blank" rel="noopener noreferrer">Route</a>
          : place?.stay && view.canEdit && <button className="primary" onClick={() => view.open({ sheet: 'item', kind: 'lodging', item: place.stay! })}>Add address to {place.title}</button>}
        {here && (chosen || !view.canEdit) && <a className="button" href={here} target="_blank" rel="noopener noreferrer">From here</a>}
        {chosen && view.canEdit && <Delete disabled={busy} onDelete={() => void save(() => supabase.from('items').delete().eq('id', chosen.id)).then((ok) => ok && onClose())} />}
      </Actions>
    </Sheet>
  )
}
