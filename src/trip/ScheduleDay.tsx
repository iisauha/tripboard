import { useState, type ReactNode } from 'react'
import { airport } from '../airports'
import { Badge, Icon } from '../Icon'
import { routeStops } from '../maps/routes'
import { supabase, type Flight, type Item } from '../supabase'
import { clock, clockIn, longDay } from '../time'
import { useSave } from '../tools/live'
import { FlightCard } from './FlightCard'
import type { Hint } from './gaps'
import { curb, isRide, type Day, type End, type Entry } from './schedule'
import { Leg, length, Stop } from './Timeline'
import type { TripView } from './view'
import './schedule.css'

export type OpenRide = (ride: { flight: Flight; end: End }) => void
type Moment = { now?: string; next?: string }

// One line on the schedule that isn't something a person typed in.
const Row = ({ icon, name, when, mark, children }: { icon: Parameters<typeof Badge>[0]['name']; name: ReactNode; when?: ReactNode; mark?: ReactNode; children?: ReactNode }) => (
  <li className="stop">
    <div className="stophead"><Badge name={icon} /><span className="name">{mark}{name}</span>{when && <span className="when">{when}</span>}</div>
    {children && <div className="stopbody">{children}</div>}
  </li>
)

const placeOf = (code: string) => [airport(code)?.city, code].filter(Boolean).join(' ')

function LineItem({ entry: e, view, mark, onRide, before, from }: {
  entry: Entry; view: TripView; mark?: ReactNode; onRide: OpenRide; before?: Item; from?: Item
}) {
  if (e.type === 'item' && e.flight) return (
    <li className="stop flightstop">
      <div className="stophead"><Badge name="flight" /><span className="name">{mark}Fly to {airport(e.flight.to_airport)?.city ?? e.flight.to_airport}</span>
        <span className="when">{clockIn(e.flight.departs_at, e.flight.from_time_zone)}</span></div>
      <FlightCard f={e.flight} view={view} />
    </li>
  )
  if (e.type === 'item') {
    const { item, ride } = e
    const at = ride && curb(ride.flight, ride.end, ride.group)
    return <>
      {!isRide(item) && <Leg item={item} prev={before} from={from} />}
      <Stop item={item} view={view} mark={mark} ride={isRide(item) && <>
        {item.travel_minutes !== null && <span>{length(item.travel_minutes)}</span>}
        {at && ride.end === 'to_airport' && <span>Be at {ride.flight.from_airport} by {clock(at.time)}</span>}</>}>
        {ride && view.canEdit && <button className="more inlinemore" onClick={() => onRide(ride)}>Compare rides</button>}
      </Stop>
    </>
  }
  if (e.type === 'land') return (
    <Row icon="flight" mark={mark} name={`Land at ${placeOf(e.flight.to_airport)}`} when={clockIn(e.flight.arrives_at, e.flight.to_time_zone)}>
      <p className="facts"><span>{e.flight.flight_number}</span>{e.flight.to_terminal && <span>Terminal {e.flight.to_terminal}</span>}<span>Local time</span></p>
    </Row>
  )
  if (e.type === 'layover') return (
    <li className="leg layover"><span className="legicon"><Icon name="walk" /></span><span>{length(e.minutes)} layover at {placeOf(e.from.to_airport)}
      {e.minutes < 90 && <small className="tight">That's short. Check that both flights are on one booking.</small>}
      {e.from.to_terminal && e.to.from_terminal && e.from.to_terminal !== e.to.from_terminal && <small>Terminal {e.from.to_terminal} to terminal {e.to.from_terminal}</small>}</span></li>
  )
  if (e.type === 'checkout') return (
    <Row icon="lodging" mark={mark} name={<button className="plainname" onClick={() => view.open({ sheet: 'item', kind: 'lodging', item: e.item })}>{e.item.title}<small>Check out</small></button>}
      when={e.item.end_time ? <>by {clock(e.item.end_time)}</> : undefined} />
  )
  const { time } = curb(e.flight, e.end, e.group)
  const toAirport = e.end === 'to_airport'
  return (
    <li className="stop open">
      <button className="stophead" onClick={() => onRide(e)}><Badge name="transport" />
        <span className="name">{toAirport ? `Getting to ${e.flight.from_airport}` : `Getting from ${e.flight.to_airport}`}
          <small>{toAirport ? `Be there by about ${clock(time)}` : `Out of the airport around ${clock(time)}`}</small></span>
        <span className="pillbutton">{e.group ? 'Pick a ride' : 'Compare rides'}</span></button>
    </li>
  )
}

export function ScheduleDay({ day: d, view, moment, hints, onRide, onHint, heading }: {
  day: Day; view: TripView; moment: Moment; hints: Hint[]; onRide: OpenRide; onHint: () => void; heading?: ReactNode
}) {
  const placed = (i: Item) => routeStops([i]).length > 0
  // The day starts where you slept, unless you land somewhere first.
  let from = d.woke && placed(d.woke) ? d.woke : undefined
  let before: Item | undefined
  return (
    <>
      {heading}
      {hints.length > 0 && <Hints hints={hints} view={view} onRide={onRide} onDone={onHint} />}
      {d.entries.length > 0 && <ol className="timeline">{d.entries.map((e) => {
        const mark = e.key === moment.now ? <span className="moment now">Now</span> : e.key === moment.next ? <span className="moment">Next</span> : undefined
        const row = <LineItem key={e.key} entry={e} view={view} mark={mark} onRide={onRide} before={before} from={from} />
        if (e.type === 'item' && !e.flight) { before = e.item; if (placed(e.item)) from = e.item }
        else if (e.type === 'item' || e.type === 'land') { before = undefined; from = undefined }
        return mark ? <MarkedRow key={e.key} name={e.key === moment.now ? 'now' : 'next'}>{row}</MarkedRow> : row
      })}</ol>}
      {d.entries.length === 0 && d.planB.length === 0 && <p className="empty">Nothing planned yet.</p>}
      {d.planB.length > 0 && <><h3 className="planb">Plan B<small>If you're tired or it rains</small></h3>
        <ol className="timeline">{d.planB.map((i, n) => [<Leg key={`${i.id}-leg`} item={i} prev={d.planB[n - 1]} from={d.planB.slice(0, n).filter(placed).at(-1)} />,
          <Stop key={i.id} item={i} view={view} />])}</ol></>}
    </>
  )
}

// Somewhere for the page to scroll to.
const MarkedRow = ({ name, children }: { name: string; children: ReactNode }) => <><li className="anchor" data-moment={name} aria-hidden="true" />{children}</>

export const DayHeading = ({ day, number, view, map, onAdd }: {
  day: Day; number: number; view: TripView; map?: { open: boolean; toggle: () => void }; onAdd: () => void
}) => (
  <header className="dayhead">
    <h3>{longDay(day.day)}<small>{[number > 0 && `Day ${number}`, day.stay && `Sleeping at ${day.stay.title}`].filter(Boolean).join(' · ')}</small></h3>
    {map && <button className="mapbutton" aria-expanded={map.open} aria-label={`Map of ${longDay(day.day)}`} onClick={map.toggle}><Icon name="pin" />Map</button>}
    {view.canEdit && view.days.includes(day.day) && <button className="round small" aria-label={`Add to ${longDay(day.day)}`} onClick={onAdd}><Icon name="plus" /></button>}
  </header>
)

const icons = { bag: 'bag', phone: 'phone', walk: 'walk' } as const

// Folded by default, so the schedule itself stays easy to read.
function Hints({ hints, view, onRide, onDone }: { hints: Hint[]; view: TripView; onRide: OpenRide; onDone: () => void }) {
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
    <details className="hints">
      <summary><Badge name="bulb" /><span className="name">Easy to forget</span><span className="count">{hints.length}</span><Icon name="down" /></summary>
      <ul>{hints.map((h) => (
        <li key={h.id}>
          <Icon name={h.icon in icons ? icons[h.icon as keyof typeof icons] : h.icon} />
          <p><b>{h.title}</b><small>{h.detail}</small></p>
          <div>
            {(h.add || h.change) && <button disabled={busy} aria-label={`${h.add ? 'Add' : 'Update'}: ${h.title}`} onClick={() => void accept(h)}>{busy && working === h.id ? 'Saving…' : h.add ? 'Add' : h.change!.to.travel_minutes ? 'Add the walk' : 'Update'}</button>}
            {(h.open || h.change) && <button aria-label={`Edit: ${h.title}`} onClick={() => { const item = h.open ?? h.change!.item; view.open({ sheet: 'item', kind: item.kind, item }) }}>Edit</button>}
            {h.ride && <button aria-label={`Compare rides: ${h.title}`} onClick={() => onRide(h.ride!)}>Compare rides</button>}
            <button className="dismiss" disabled={busy} aria-label={`Dismiss: ${h.title}`} onClick={() => void run(h, () => hide(h))}>Dismiss</button>
          </div>
        </li>))}</ul>
      {error && <p role="alert" className="error">{error}</p>}
    </details>
  )
}
