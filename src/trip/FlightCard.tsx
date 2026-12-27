import { useState } from 'react'
import { airport } from '../airports'
import { lookUpFlight } from '../flightLookup'
import { Icon } from '../Icon'
import { clockIn, dayCount, duration, isoToZoned, longDay } from '../time'
import { supabase, type Flight } from '../supabase'
import { Attachments } from '../tools/Attachments'
import type { TripView } from './view'
import '../flights.css'

const DAY = 86_400_000
const labels: Record<string, string> = {
  Expected: 'On schedule', EnRoute: 'In the air', CheckIn: 'Check-in open', Boarding: 'Boarding', GateClosed: 'Gate closed',
  Departed: 'Departed', Delayed: 'Delayed', Approaching: 'Landing soon', Arrived: 'Landed', Canceled: 'Canceled',
  Diverted: 'Diverted', CanceledUncertain: 'May be canceled',
}
const trouble = ['Delayed', 'Canceled', 'Diverted', 'CanceledUncertain']

// Shown only when it differs from the timetable by at least 5 minutes.
const moved = (expected: string | null, planned: string, zone: string) =>
  expected && Math.abs(Date.parse(expected) - Date.parse(planned)) >= 300_000 ? clockIn(expected, zone) : null

async function refresh(f: Flight): Promise<string> {
  const day = isoToZoned(f.departs_at, f.from_time_zone).slice(0, 10)
  const legs = await lookUpFlight(f.trip_id, f.flight_number.replace(' ', ''), day)
  if (typeof legs === 'string') return legs
  const leg = legs.find((l) => l.from === f.from_airport && l.to === f.to_airport)
  if (!leg) return 'No update found for this route.'
  const departs = leg.departsAt ?? f.departs_at
  const arrives = leg.arrivesAt ?? f.arrives_at
  const newTimes = Date.parse(arrives) > Date.parse(departs) ? { departs_at: departs, arrives_at: arrives } : {}
  const { error } = await supabase.from('flights').update({
    ...newTimes, live_status: leg.status, status_checked_at: new Date().toISOString(),
    expected_departs_at: leg.expectedDepartsAt, expected_arrives_at: leg.expectedArrivesAt,
    from_terminal: leg.fromTerminal ?? f.from_terminal, to_terminal: leg.toTerminal ?? f.to_terminal,
  }).eq('item_id', f.item_id)
  if (error) return "Couldn't save the update."
  if (newTimes.departs_at && Date.parse(newTimes.departs_at) !== Date.parse(f.departs_at)) {
    const [newDay, start_time] = isoToZoned(newTimes.departs_at, f.from_time_zone).split('T')
    const shifted = await supabase.from('items').update({ day: newDay, start_time }).eq('id', f.item_id)
    if (shifted.error) return "The flight time changed, but the itinerary couldn't be updated."
  }
  return ''
}

export function FlightCard({ f, view }: { f: Flight; view: TripView }) {
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const leaves = moved(f.expected_departs_at, f.departs_at, f.from_time_zone)
  const lands = moved(f.expected_arrives_at, f.arrives_at, f.to_time_zone)
  const terminals = [f.from_terminal && `${f.from_airport} terminal ${f.from_terminal}`, f.to_terminal && `${f.to_airport} terminal ${f.to_terminal}`].filter(Boolean)
  const status = f.live_status && labels[f.live_status]
  // The only way to open a flight that falls outside the trip's days.
  const item = view.items.find((i) => i.id === f.item_id)
  const canCheck = view.canEdit && Date.parse(f.arrives_at) > Date.now() - DAY
  const firstDay = isoToZoned(f.departs_at, f.from_time_zone).slice(0, 10)
  const lastDay = isoToZoned(f.arrives_at, f.to_time_zone).slice(0, 10)
  const later = dayCount(firstDay, lastDay) - 1
  const check = async () => {
    setBusy(true)
    const problem = await refresh(f)
    setBusy(false)
    setNote(problem)
    view.reload()
  }
  return (
    <article className="card flightcard">
      <div className="end"><span>{airport(f.from_airport)?.city ?? ' '}</span><strong>{f.from_airport}</strong><span>{clockIn(f.departs_at, f.from_time_zone)}</span></div>
      <div className="path"><span>{f.flight_number}</span><i><Icon name="flight" /></i><span>{duration(f.departs_at, f.arrives_at)}</span></div>
      <div className="end arrive"><span>{airport(f.to_airport)?.city ?? ' '}</span><strong>{f.to_airport}</strong><span>{clockIn(f.arrives_at, f.to_time_zone)}{later > 0 && <sup title={longDay(lastDay)}>+{later}</sup>}</span></div>
      <footer>
        <p><span>{longDay(firstDay)}</span>
        {status && <b className={trouble.includes(f.live_status!) ? 'late' : undefined}>{status}</b>}
        {leaves && <b className="late">Now leaves {leaves}</b>}
        {lands && <b className="late">Now lands {lands}</b>}
        {terminals.map((t) => <span key={String(t)}>{t}</span>)}</p>
        <div>{canCheck && <button disabled={busy} onClick={() => void check()}>{busy ? 'Checking…' : 'Check status'}</button>}
          {item && <button aria-label={`Details of flight ${f.flight_number}`} onClick={() => view.open({ sheet: 'item', kind: 'flight', item })}>Details</button>}</div>
        {note && <small role="status">{note}</small>}
        {f.status_checked_at && <small>Checked {new Date(f.status_checked_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. Flight data by AeroDataBox.</small>}
      </footer>
      <Attachments itemId={f.item_id} view={view} add />
    </article>
  )
}

const nextOf = (flights: Flight[]) => flights.find((f) => Date.parse(f.expected_arrives_at ?? f.arrives_at) > Date.now())

export function NextFlight({ view }: { view: TripView }) {
  const next = nextOf(view.flights)
  return next ? <FlightCard f={next} view={view} /> : null
}

// The next flight already sits at the top.
export function OtherFlights({ view }: { view: TripView }) {
  const next = nextOf(view.flights)
  const others = view.flights.filter((f) => f !== next)
  if (!others.length) return null
  return <section className="flights"><h2 className="over">{next ? 'Other flights' : 'Flights'}</h2>{others.map((f) => <FlightCard key={f.item_id} f={f} view={view} />)}</section>
}
