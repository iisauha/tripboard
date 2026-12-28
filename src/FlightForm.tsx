import { useState, type FormEvent } from 'react'
import { airport, allZones } from './airports'
import { lookUpFlight, type Leg } from './flightLookup'
import { FlightPath } from './FlightPath'
import { Actions, Ask, Big, Delete, Lines, Pick, PickDate, TextPill, TimePill, doneOnReturn } from './Form'
import { Icon } from './Icon'
import { Sheet } from './Sheet'
import { clockIn, dayAndDate, isoToZoned, zonedToIso } from './time'
import { supabase, type Flight, type Item, type Trip } from './supabase'
import './flights.css'

// One end of the flight, in that airport's own time.
type End = { code: string; zone: string; day: string; time: string; terminal: string }
type Step = 'find' | 'found' | 'type'
type Props = { trip: Trip; day: string; item?: Item; flight?: Flight; canEdit: boolean; onClose: () => void; onSaved: () => void }

const nameOfItem = (from: string, to: string) => `${from} to ${to}`
const spaced = (n: string) => n.replace(/^([A-Z0-9]{2}|[A-Z]{3})(\d+[A-Z]?)$/, '$1 $2')
const shift = (d: string, days: number) => new Date(Date.parse(`${d}T00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
const daysApart = (a: string, b: string) => (Date.parse(`${b}T00:00Z`) - Date.parse(`${a}T00:00Z`)) / 86_400_000

function endOf(code: string, zone: string, iso: string, terminal: string | null): End {
  const [day, time] = isoToZoned(iso, zone).split('T') as [string, string]
  return { code, zone, day, time, terminal: terminal ?? '' }
}
const isWhole = (l: Leg) => Boolean(l.from && l.to && l.departsAt && l.arrivesAt && l.fromZone && l.toZone)

function Airport({ label, end, onChange }: { label: string; end: End; onChange: (end: End) => void }) {
  const set = (raw: string) => {
    const code = raw.toUpperCase().replace(/[^A-Z]/g, '')
    onChange({ ...end, code, zone: airport(code)?.zone ?? '', terminal: '' })
  }
  return <>
    <Ask label={label}>
      <TextPill label={`${label} airport`} size={4} required pattern="[A-Z]{3}" maxLength={3} title="Three-letter airport code, such as JFK" placeholder="Code"
        autoCapitalize="characters" autoCorrect="off" spellCheck={false} enterKeyHint="done" value={end.code} onChange={(e) => set(e.target.value)} />
      <TimePill label={label === 'From' ? 'Leaves at' : 'Lands at'} value={end.time} empty="Time" onChange={(time) => onChange({ ...end, time })} /></Ask>
    {end.code.length === 3 && !airport(end.code) && <Pick label={`${end.code} time zone`} value={end.zone} options={allZones.map((z) => [z, z.replaceAll('_', ' ')] as const)} onChange={(zone) => onChange({ ...end, zone })} />}
  </>
}

export function FlightForm({ trip, day, item, flight, canEdit, onClose, onSaved }: Props) {
  const [step, setStep] = useState<Step>(flight ? 'type' : 'find')
  const [number, setNumber] = useState(flight ? spaced(flight.flight_number.replace(' ', '')) : '')
  const [from, setFrom] = useState<End>(flight ? endOf(flight.from_airport, flight.from_time_zone, flight.departs_at, flight.from_terminal) : { code: '', zone: '', day, time: '', terminal: '' })
  const [to, setTo] = useState<End>(flight ? endOf(flight.to_airport, flight.to_time_zone, flight.arrives_at, flight.to_terminal) : { code: '', zone: '', day, time: '', terminal: '' })
  const [legs, setLegs] = useState<Leg[]>([])
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const clean = number.toUpperCase().replace(/[\s-]+/g, '')

  // Moving the day it leaves moves the landing along with it.
  function changeDay(next: string) {
    if (!next) return
    setTo((old) => ({ ...old, day: shift(next, daysApart(from.day, old.day)) }))
    setFrom((old) => ({ ...old, day: next }))
  }

  function use(leg: Leg) {
    setLegs([])
    const fill = (old: End, code: string | null, zone: string | null, iso: string | null, terminal: string | null): End => {
      const place = code ?? old.code, z = zone ?? airport(place)?.zone ?? ''
      return iso && z ? endOf(place, z, iso, terminal) : { ...old, code: place, zone: z, terminal: terminal ?? '' }
    }
    setFrom((old) => fill(old, leg.from, leg.fromZone, leg.departsAt, leg.fromTerminal))
    setTo((old) => fill(old, leg.to, leg.toZone, leg.arrivesAt, leg.toTerminal))
    if (!isWhole(leg)) setNote('We found only part of this flight. Add the rest.')
    setStep(isWhole(leg) ? 'found' : 'type')
  }

  async function find() {
    setNote('')
    if (!/^[A-Z0-9]{2,3}[0-9]{1,4}[A-Z]?$/.test(clean)) return setError('Enter a flight number, such as XX 1234.')
    setBusy(true)
    const found = await lookUpFlight(trip.id, clean, from.day)
    setBusy(false)
    if (typeof found === 'string') {
      setNote(found.startsWith('No flight') ? `We couldn't find ${spaced(clean)} that day. Add it yourself.` : `${found} Add it yourself.`)
      return setStep('type')
    }
    if (found.length === 1) use(found[0]!)
    else setLegs(found)
  }

  // Back to the start, with nothing kept from the flight that wasn't theirs.
  function notMine() {
    const empty = { code: '', zone: '', day: from.day, time: '', terminal: '' }
    setFrom(empty)
    setTo(empty)
    setLegs([])
    setStep('find')
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    if (step === 'find') return find()
    if (!from.time || !to.time) return setError('Add the time it leaves and the time it lands.')
    if (!from.zone || !to.zone) return setError('Choose the time zone of the airport.')
    const row = {
      flight_number: clean, from_airport: from.code, to_airport: to.code, from_time_zone: from.zone, to_time_zone: to.zone,
      from_terminal: from.terminal || null, to_terminal: to.terminal || null,
      departs_at: zonedToIso(`${from.day}T${from.time}`, from.zone), arrives_at: zonedToIso(`${to.day}T${to.time}`, to.zone),
    }
    if (row.arrives_at <= row.departs_at) return setError('It lands before it takes off. Check the day it lands.')
    const event = { day: from.day, start_time: from.time }
    const title = nameOfItem(from.code, to.code)
    setBusy(true)
    if (item && flight) {
      const same = Date.parse(row.departs_at) === Date.parse(flight.departs_at) && Date.parse(row.arrives_at) === Date.parse(flight.arrives_at)
        && clean === flight.flight_number.replace(' ', '') && from.code === flight.from_airport && to.code === flight.to_airport
      // What was last heard about the old flight says nothing about the new one.
      const stale = same ? {} : { live_status: null, status_checked_at: null, expected_departs_at: null, expected_arrives_at: null }
      const { error } = await supabase.from('flights').update({ ...row, ...stale }).eq('item_id', item.id)
      const named = item.title === nameOfItem(flight.from_airport, flight.to_airport) ? { title } : {}
      const failed = error ?? (await supabase.from('items').update({ ...event, ...named }).eq('id', item.id)).error
      setBusy(false)
      return failed ? setError("Couldn't save the flight. Check your connection, then try again.") : onSaved()
    }
    const added = await supabase.from('items').insert({ ...event, trip_id: trip.id, kind: 'flight', status: 'booked', title }).select('id').single()
    if (added.error) { setBusy(false); return setError("Couldn't save the flight. Try again.") }
    const { error } = await supabase.from('flights').insert({ ...row, item_id: added.data.id as string, trip_id: trip.id })
    if (!error) return onSaved()
    await supabase.from('items').delete().eq('id', added.data.id as string)
    setBusy(false)
    setError("Couldn't save the flight. Check the flight number, then try again.")
  }

  async function remove() {
    setBusy(true)
    const { error } = await supabase.from('items').delete().eq('id', item!.id)
    setBusy(false)
    if (error) return setError("Couldn't delete it. Try again.")
    onSaved()
  }

  const leaves = <PickDate label="Leaves" value={from.day} onChange={changeDay} />
  const numberField = { required: true, maxLength: 9, pattern: '[A-Za-z0-9]{2,3}[ \\-]?[0-9]{1,4}[A-Za-z]?', title: 'Airline code and number, such as XX 1234', placeholder: 'XX 1234',
    autoCapitalize: 'characters', autoCorrect: 'off', spellCheck: false, enterKeyHint: 'done', value: number,
    onChange: (e: { target: HTMLInputElement }) => { setNumber(e.target.value); setLegs([]) } } as const
  return (
    <Sheet title={item ? 'Edit flight' : 'Add flight'} onClose={onClose}>
      <form onSubmit={(e) => void save(e)} onKeyDown={step === 'type' ? doneOnReturn : undefined}>
        <fieldset className="bare" disabled={!canEdit || busy}>
          {step === 'find' && <><Big label="Flight number" icon="flight" {...numberField} />{leaves}</>}
          {step === 'find' && legs.length > 1 && <div className="wide" role="group" aria-label="Which one is yours?"><p className="flightnote left">This number has more than one flight that day. Which one is yours?</p>
            <Lines>{legs.map((l, i) => <li key={i}><button type="button" onClick={() => use(l)}><span className="plainicon"><Icon name="flight" /></span>
              <span className="name">{l.from ?? '?'} to {l.to ?? '?'}<small>{l.departsAt && l.fromZone && clockIn(l.departsAt, l.fromZone)}</small></span></button></li>)}</Lines></div>}
          {step === 'found' && <>
            <FlightPath number={spaced(clean)} from={from} to={to} departsAt={zonedToIso(`${from.day}T${from.time}`, from.zone)} arrivesAt={zonedToIso(`${to.day}T${to.time}`, to.zone)} />
            <p className="flightnote">{dayAndDate(from.day)}. Lands {dayAndDate(to.day)}. Times are local.<small>Flight data by AeroDataBox.</small></p></>}
          {step === 'type' && <>
            {note && <p className="flightnote left">{note}</p>}
            {item && <><Ask label="Flight"><TextPill label="Flight number" size={8} {...numberField} /></Ask>{leaves}</>}
            <Airport label="From" end={from} onChange={setFrom} />
            <Airport label="To" end={to} onChange={setTo} />
            <PickDate label="Lands" value={to.day} min={from.day && shift(from.day, -1)} onChange={(d) => { if (d) setTo({ ...to, day: d }) }} /></>}
        </fieldset>
        {error && <p role="alert" className="error">{error}</p>}
        {canEdit && !(step === 'find' && legs.length > 1) && <Actions>
          <button className="primary" disabled={busy}>{step === 'find' ? (busy ? 'Looking…' : 'Find flight') : busy ? 'Saving…' : item ? 'Save' : 'Add flight'}</button>
          {step === 'found' && <button type="button" disabled={busy} onClick={notMine}>Not mine</button>}
          {item && <Delete disabled={busy} onDelete={() => void remove()} />}
        </Actions>}
      </form>
    </Sheet>
  )
}
