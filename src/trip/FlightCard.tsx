import { useState } from 'react'
import { lookUpFlight } from '../flightLookup'
import { FlightPath } from '../FlightPath'
import { clockIn, isoToZoned, longDay } from '../time'
import { supabase, type Flight } from '../supabase'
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

// The one thing worth knowing at a glance, or null when all is well.
export function flightTrouble(f: Flight) {
  const leaves = moved(f.expected_departs_at, f.departs_at, f.from_time_zone)
  const lands = moved(f.expected_arrives_at, f.arrives_at, f.to_time_zone)
  const bad = f.live_status && trouble.includes(f.live_status) ? labels[f.live_status] : null
  if (bad && f.live_status !== 'Delayed') return bad
  if (leaves) return `Now leaves ${leaves}`
  return bad ?? (lands && `Now lands ${lands}`)
}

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
  const canCheck = view.canEdit && Date.parse(f.arrives_at) > Date.now() - DAY
  const firstDay = isoToZoned(f.departs_at, f.from_time_zone).slice(0, 10)
  const lastDay = isoToZoned(f.arrives_at, f.to_time_zone).slice(0, 10)
  const check = async () => {
    setBusy(true)
    const problem = await refresh(f)
    setBusy(false)
    setNote(problem)
    view.reload()
  }
  return (
    <section className="flightcard" aria-label="Flight">
      <FlightPath number={f.flight_number} from={{ code: f.from_airport, time: isoToZoned(f.departs_at, f.from_time_zone).slice(11) }}
        to={{ code: f.to_airport, time: isoToZoned(f.arrives_at, f.to_time_zone).slice(11) }} departsAt={f.departs_at} arrivesAt={f.arrives_at} />
      <footer>
        <p><span>{longDay(firstDay)}{lastDay !== firstDay && `, lands ${longDay(lastDay)}`}</span>
        {status && <b className={trouble.includes(f.live_status!) ? 'late' : undefined}>{status}</b>}
        {leaves && <b className="late">Now leaves {leaves}</b>}
        {lands && <b className="late">Now lands {lands}</b>}
        {terminals.map((t) => <span key={String(t)}>{t}</span>)}</p>
        {canCheck && <button disabled={busy} onClick={() => void check()}>{busy ? 'Checking…' : 'Check status'}</button>}
        {note && <small role="status">{note}</small>}
        {f.status_checked_at && <small>Checked {new Date(f.status_checked_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. Flight data by AeroDataBox.</small>}
      </footer>
    </section>
  )
}
