import { useState, type FormEvent } from 'react'
import { airport, allZones } from './airports'
import { googleFlights, lookUpFlight, type Leg } from './flightLookup'
import { Part, Sheet } from './Sheet'
import { clock, clockIn, dayAndDate, isoToZoned, zonedToIso } from './time'
import { supabase, type Trip } from './supabase'
import './flights.css'

type End = { code: string; zone: string; at: string; terminal: string }

function AirportFields({ label, example, when, end, onChange }: { label: string; example: string; when: string; end: End; onChange: (end: End) => void }) {
  const known = airport(end.code)
  const setCode = (raw: string) => {
    const code = raw.toUpperCase()
    onChange({ ...end, code, zone: airport(code)?.zone ?? '', terminal: '' })
  }
  return (
    <>
      <label>{label}<input required pattern="[A-Za-z]{3}" maxLength={3} title="Three-letter airport code, such as JFK"
        autoCapitalize="characters" placeholder={example} value={end.code} onChange={(e) => setCode(e.target.value)} />
        {known && <small>{known.city}</small>}</label>
      <label>Terminal<input maxLength={20} placeholder="Optional" value={end.terminal} onChange={(e) => onChange({ ...end, terminal: e.target.value })} /></label>
      {!known && end.code.length === 3 && <label className="wide">{end.code} time zone<select required value={end.zone} onChange={(e) => onChange({ ...end, zone: e.target.value })}>
        <option value="" disabled>Choose</option>
        {[...new Set([end.zone, ...allZones])].filter(Boolean).map((z) => <option key={z}>{z}</option>)}</select></label>}
      <label className="wide">{when}<input type="datetime-local" required value={end.at} onChange={(e) => onChange({ ...end, at: e.target.value })} /></label>
    </>
  )
}

const fill = (old: End, code: string | null, zone: string | null, iso: string | null, terminal: string | null): End => {
  const z = zone ?? (code && airport(code)?.zone) ?? ''
  return { code: code ?? old.code, zone: z || old.zone, at: iso && z ? isoToZoned(iso, z) : old.at, terminal: terminal ?? '' }
}
const legTime = (l: Leg) => (l.departsAt && l.fromZone ? clockIn(l.departsAt, l.fromZone) : '')

export function FlightForm({ trip, day, onClose, onSaved }: { trip: Trip; day: string; onClose: () => void; onSaved: () => void }) {
  const [number, setNumber] = useState('')
  const [date, setDate] = useState(day)
  const [from, setFrom] = useState<End>({ code: '', zone: '', at: `${day}T09:00`, terminal: '' })
  const [to, setTo] = useState<End>({ code: '', zone: '', at: `${day}T11:00`, terminal: '' })
  const [legs, setLegs] = useState<Leg[]>([])
  const [picked, setPicked] = useState<Leg | null>(null)
  const [byHand, setByHand] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<'' | 'look' | 'save'>('')
  const cleanNumber = number.toUpperCase().replace(/[\s-]+/g, '')

  // A flight found for another number or day no longer counts.
  const forget = () => { setPicked(null); setLegs([]); setNote('') }

  // Keeps the times below on the day chosen at the top.
  const changeDate = (next: string) => {
    setDate(next)
    forget()
    const move = Date.parse(`${next}T00:00Z`) - Date.parse(`${from.at.slice(0, 10)}T00:00Z`)
    if (!move) return
    const shift = (old: End) => (old.at ? { ...old, at: new Date(Date.parse(`${old.at}Z`) + move).toISOString().slice(0, 16) } : old)
    setFrom(shift)
    setTo(shift)
  }

  const typed = from.code.length === 3 && to.code.length === 3
  // Until the flight is known, the main button looks it up.
  const ready = byHand || picked !== null

  const use = (leg: Leg) => {
    setPicked(leg)
    setFrom((old) => fill(old, leg.from, leg.fromZone, leg.departsAt, leg.fromTerminal))
    setTo((old) => fill(old, leg.to, leg.toZone, leg.arrivesAt, leg.toTerminal))
    const complete = leg.from && leg.to && leg.departsAt && leg.arrivesAt
    if (!complete) setByHand(true)
    setNote(complete ? 'Found it. Check it against your booking.' : 'Only part of this flight was found. Fill in the rest below.')
  }

  const fillIn = (why: string) => { setNote(why); setByHand(true) }

  async function look() {
    setError('')
    setNote('')
    setLegs([])
    setPicked(null)
    if (!/^[A-Z0-9]{2,3}[0-9]{1,4}[A-Z]?$/.test(cleanNumber) || !date) return setError('Enter a flight number, such as XX 1234, and the day it leaves.')
    setBusy('look')
    const found = await lookUpFlight(trip.id, cleanNumber, date)
    setBusy('')
    if (typeof found === 'string') return fillIn(`${found} You can fill in the details below.`)
    setLegs(found)
    if (found.length === 1) use(found[0]!)
    else setNote('This number covers more than one flight that day. Pick yours.')
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!ready) return look()
    const flight = {
      flight_number: cleanNumber, from_airport: from.code, to_airport: to.code,
      from_time_zone: from.zone, to_time_zone: to.zone,
      from_terminal: from.terminal.trim() || null, to_terminal: to.terminal.trim() || null,
      departs_at: zonedToIso(from.at, from.zone), arrives_at: zonedToIso(to.at, to.zone),
    }
    if (flight.arrives_at <= flight.departs_at) return setError('It lands before it takes off. Check the dates and local times.')
    setBusy('save')
    setError('')
    const [leaves, time] = from.at.split('T')
    const added = await supabase.from('items').insert({
      trip_id: trip.id, kind: 'flight', status: 'booked', title: `${from.code} to ${to.code}`, day: leaves, start_time: time,
    }).select('id').single()
    if (added.error) { setBusy(''); return setError("Couldn't save the flight. Try again.") }
    const { error } = await supabase.from('flights').insert({ ...flight, item_id: added.data.id as string, trip_id: trip.id })
    if (error) {
      await supabase.from('items').delete().eq('id', added.data.id as string)
      setBusy('')
      return setError("Couldn't save the flight. Check the flight number, then try again.")
    }
    onSaved()
  }

  return (
    <Sheet title="Add a flight" onClose={onClose}>
      <form onSubmit={(e) => void save(e)}>
        <fieldset disabled={busy !== ''}>
          <label>Flight number<input required autoCapitalize="characters" autoCorrect="off" autoComplete="off" spellCheck={false} placeholder="XX 1234" maxLength={9} value={number} onChange={(e) => { setNumber(e.target.value); forget() }}
            pattern="[A-Za-z0-9]{2,3}[ \-]?[0-9]{1,4}[A-Za-z]?" title="Airline code and number, such as XX 1234" /></label>
          <label>Leaves on<input type="date" value={date} onChange={(e) => changeDate(e.target.value)} /></label>
          {ready && !picked && legs.length === 0 && <button type="button" className="wide" onClick={() => void look()}>{busy === 'look' ? 'Looking…' : 'Look up flight'}</button>}
          {legs.length > 1 && <div className="wide legs" role="group" aria-label="Flights found">{legs.map((l, i) => (
            <button type="button" key={i} aria-pressed={l === picked} onClick={() => use(l)}>
              <span>{l.from ?? '?'} to {l.to ?? '?'}</span><small>{legTime(l)}</small></button>))}</div>}
          <p className="wide looknote" role="status">{note}{legs.length > 0 && <small> Flight data by AeroDataBox.</small>}</p>
          {picked && typed && <ul className="wide found">{[[from, 'Leaves'], [to, 'Lands']].map(([end, word]) => typeof end === 'object' && typeof word === 'string' && end.at && <li key={word}>
            <b>{end.code}</b><span>{word} {dayAndDate(end.at.slice(0, 10))}, {clock(end.at.slice(11))}{end.terminal && `, terminal ${end.terminal}`}</span></li>)}</ul>}
          {ready ? <Part title="Airports and times" open={byHand}>
            <AirportFields label="From" example="JFK" when="Departs (local time)" end={from} onChange={setFrom} />
            <AirportFields label="To" example="LIS" when="Lands (local time there)" end={to} onChange={setTo} />
          </Part> : <button type="button" className="wide more" onClick={() => setByHand(true)}>Type it in myself</button>}
        </fieldset>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="actions"><button className="primary" disabled={busy !== ''}>{busy === 'save' ? 'Saving…' : busy === 'look' ? 'Looking…' : ready ? 'Save flight' : 'Look up flight'}</button></div>
        <p className="shop">Not booked yet? <a href={googleFlights(from.code, to.code, date)} target="_blank" rel="noreferrer">Search Google Flights</a></p>
      </form>
    </Sheet>
  )
}
