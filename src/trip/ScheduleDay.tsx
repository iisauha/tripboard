import { Fragment, useState } from 'react'
import { airport } from '../airports'
import { Icon } from '../Icon'
import { citiesOn } from '../places/cities'
import { Sheet } from '../Sheet'
import { supabase, type Flight, type Item } from '../supabase'
import { clock, clockIn, longDay, shortDay, weekdayOf } from '../time'
import { useSave } from '../tools/live'
import { flightTrouble } from './FlightCard'
import { backupNote } from './backups'
import { ForkRow } from './Fork'
import { forkSpots, type Fork } from './forks'
import type { Hint } from './gaps'
import { curb, departs, lands, rideTitle, wayTo, type Day, type End, type Entry } from './schedule'
import { EventRow, length, price, travelTo, type Row, type Way } from './Timeline'
import type { TripView } from './view'
import './schedule.css'

export type OpenRide = (ride: { flight: Flight; end: End }) => void

const cityOf = (code: string) => airport(code)?.city ?? code
const join = (parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(' · ')
const terminal = (t: string | null) => t && `Terminal ${t}`

export function statusOf(i: Item): Row['status'] {
  if (i.status === 'to_book') return { text: 'Needs booking', tone: 'todo' }
  if (i.reserved_time) return { text: i.reserved_time.slice(0, 5) === i.start_time?.slice(0, 5) ? 'Reserved' : `Reserved for ${clock(i.reserved_time)}`, tone: 'good' }
  return i.status === 'booked' ? { text: 'Booked', tone: 'good' } : null
}

export function stopRow(i: Item, way: Way, items: Item[] = []): Row {
  const backups = backupNote(i, items)
  const base = { icon: i.kind, title: i.title, when: clock(i.start_time), status: statusOf(i), done: i.status === 'done' }
  if (i.kind === 'lodging') return { ...base, detail: join([backups, 'Check in', i.end_day && `until ${shortDay(i.end_day)}`]) }
  const travel = travelTo(i, way)
  const tight = Boolean(travel?.short)
  return {
    ...base,
    status: base.status?.tone === 'todo' || !tight ? base.status : { text: `Tight: ${travel!.text}`, tone: 'bad' },
    detail: join([backups, i.optional && 'Optional', (!tight || base.status?.tone === 'todo') && travel?.text, i.end_time && `until ${clock(i.end_time)}`, i.address, price(i)].filter(Boolean).slice(0, 2)),
  }
}

function rowOf(e: Entry, way: Way, items: Item[]): Row {
  switch (e.type) {
    case 'item': {
      const { flight: f, ride, item } = e
      if (f) {
        const trouble = flightTrouble(f)
        const [out, back] = [clockIn(f.departs_at, f.from_time_zone), clockIn(f.arrives_at, f.to_time_zone)]
        return { icon: 'flight', title: `Fly to ${cityOf(f.to_airport)}`, when: out, status: trouble ? { text: trouble, tone: 'bad' } : null,
          // One that lands another day has a row there too, and each names the other.
          detail: join([f.flight_number, `lands ${e.overnight ? `${weekdayOf(lands(f).day)} ` : ''}${back}`, terminal(f.from_terminal)]) }
      }
      if (!ride) return stopRow(item, way, items)
      return { icon: 'transport', mode: item.travel_mode, title: rideTitle(item, ride),
        // Without a length nobody knows when to leave yet.
        when: item.travel_minutes === null && ride.end === 'to_airport' ? null : clock(item.start_time), status: statusOf(item), done: item.status === 'done',
        detail: join([item.travel_minutes !== null && length(item.travel_minutes), ride.end === 'to_airport' && `be there by ${clock(curb(ride.flight, ride.end, ride.group).time)}`, ride.end === 'from_airport' && `from ${ride.flight.to_airport}`]) }
    }
    case 'land': return { icon: 'flight', title: `Land in ${cityOf(e.flight.to_airport)}`, when: clockIn(e.flight.arrives_at, e.flight.to_time_zone),
      detail: join([e.flight.flight_number, `left ${e.flight.from_airport} ${weekdayOf(departs(e.flight).day)} ${clockIn(e.flight.departs_at, e.flight.from_time_zone)}`, terminal(e.flight.to_terminal)]) }
    case 'layover': return { icon: 'walk', title: `Change in ${cityOf(e.from.to_airport)}`,
      status: e.minutes < 90 ? { text: `Only ${length(e.minutes)}`, tone: 'bad' } : null,
      detail: join([e.minutes >= 90 && `${length(e.minutes)} layover`, e.from.to_terminal && e.to.from_terminal && e.from.to_terminal !== e.to.from_terminal && `Terminal ${e.from.to_terminal} to ${e.to.from_terminal}`]) }
    case 'checkout': return { icon: 'lodging', title: e.item.title, when: clock(e.item.end_time), detail: 'Check out' }
    case 'ride': {
      const { time } = curb(e.flight, e.end, e.group)
      const there = e.end === 'to_airport'
      return { icon: 'transport', title: there ? `Getting to ${e.flight.from_airport}` : `Getting from ${e.flight.to_airport}`,
        status: { text: 'Pick a ride', tone: 'todo' }, detail: there ? `be there by ${clock(time)}` : `out around ${clock(time)}` }
    }
  }
}

export function ScheduleDay({ day: d, items, forks, moment, onRide, onEvent, onFork }: {
  day: Day; items: Item[]; forks: Fork[]; onFork: (id: string) => void; moment: { now?: string; next?: string }; onRide: OpenRide; onEvent: (key: string) => void
}) {
  const spots = forkSpots(d, forks)
  const split = (key: string) => spots.get(key)?.map((f) => <li key={f.id}><ForkRow fork={f} onOpen={() => onFork(f.id)} /></li>)
  // Saved for the whole day before forks existed.
  const spare = d.planB.filter((i) => !forks.some((f) => f.id === i.fork_id))
  if (!d.entries.length && !spare.length && !spots.size) return <p className="empty">Nothing planned yet.</p>
  // Every row opens the event it belongs to, so a landing opens its flight.
  const open = (e: Entry) => e.type === 'ride' ? onRide(e) : e.type === 'item' && e.ride ? onRide(e.ride) : onEvent(e.type === 'land' ? e.flight.item_id : e.type === 'layover' ? e.to.item_id : e.item.id)
  return (
    <>
      {(d.entries.length > 0 || spots.size > 0) && <ol className="timeline">{d.entries.map((e) => {
        const at = e.key === moment.now ? 'now' : e.key === moment.next ? 'next' : undefined
        return <Fragment key={e.key}>{split(e.key)}<li data-moment={at} className={e.type === 'item' && forks.some((f) => f.id === e.item.fork_id) ? 'inplan' : undefined}><EventRow row={rowOf(e, wayTo(d, e.key), items)} onOpen={() => open(e)}
          mark={at && <small className={`moment ${at}`}>{at === 'now' ? 'Now' : 'Next'}</small>} /></li></Fragment>
      })}{split('')}</ol>}
      {spare.length > 0 && <><h4 className="planb">Plan B, if you're tired or it rains</h4>
        <ol className="timeline">{spare.map((i) => <li key={i.id}><EventRow row={stopRow(i, wayTo(d, i.id))} onOpen={() => onEvent(i.id)} /></li>)}</ol></>}
    </>
  )
}

export function DayHeading({ day, number, view, map }: {
  day: string; number: number; view: TripView; map?: { open: boolean; toggle: () => void }
}) {
  // On a travel day, both places.
  const places = citiesOn(view.cities, day).slice(-2).map((c) => c.name).join(' to ')
  return (
    <header className="dayhead">
      <h3>{longDay(day)}<small>{join([number > 0 && `Day ${number}`, places])}</small></h3>
      {map && <button className="mapbutton" aria-expanded={map.open} aria-label={`Map of ${longDay(day)}`} onClick={map.toggle}><Icon name="pin" /><span>Map</span></button>}
    </header>
  )
}

const icons = { bag: 'bag', phone: 'phone', walk: 'walk' } as const

// The in-between things of one day, each to add or dismiss.
export function HintSheet({ day, hints, view, onRide, onDone, onClose }: { day: string; hints: Hint[]; view: TripView; onRide: OpenRide; onDone: () => void; onClose: () => void }) {
  const { busy, error, save } = useSave()
  const [working, setWorking] = useState('')
  const hide = (h: Hint) => supabase.from('hidden_hints').upsert({ trip_id: view.trip.id, hint: h.id }, { onConflict: 'trip_id,hint', ignoreDuplicates: true })

  async function run(h: Hint, work: () => PromiseLike<{ error: unknown }>) {
    setWorking(h.id)
    if (await save(work)) { onDone(); view.reload() }
    setWorking('')
  }
  const accept = (h: Hint) => run(h, async () => {
    if (h.change) return supabase.from('items').update(h.change.to).eq('id', h.change.item.id)
    const added = await supabase.from('items').insert({ ...h.add!, trip_id: view.trip.id, status: h.add!.kind === 'lodging' ? 'to_book' : 'idea' }).select('*').single<Item>()
    if (added.error) return added
    // Added is dealt with, so it doesn't come back if the plan is renamed or removed.
    return hide(h)
  })
  return (
    <Sheet title="Easy to forget" onClose={onClose}>
      <p className="lead">{longDay(day)}</p>
      <ul className="rows hints">{hints.map((h) => (
        <li key={h.id}>
          <Icon name={h.icon in icons ? icons[h.icon as keyof typeof icons] : h.icon} />
          <p className="name">{h.title}<small>{h.detail}</small></p>
          <div>
            {(h.add || h.change) && <button disabled={busy} aria-label={`${h.add ? 'Add' : 'Update'}: ${h.title}`} onClick={() => void accept(h)}>{busy && working === h.id ? 'Saving…' : h.add ? 'Add' : h.change!.to.travel_minutes ? 'Add the walk' : 'Update'}</button>}
            {(h.open || h.change) && <button aria-label={`Edit: ${h.title}`} onClick={() => { const item = h.open ?? h.change!.item; view.open({ sheet: 'item', kind: item.kind, item }) }}>Edit</button>}
            {h.ride && <button aria-label={`Pick a ride: ${h.title}`} onClick={() => onRide(h.ride!)}>Pick a ride</button>}
            <button className="dismiss" disabled={busy} aria-label={`Dismiss: ${h.title}`} onClick={() => void run(h, () => hide(h))}>Dismiss</button>
          </div>
        </li>))}</ul>
      {error && <p role="alert" className="error">{error}</p>}
    </Sheet>
  )
}
