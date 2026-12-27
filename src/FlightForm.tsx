import { useState, type FormEvent } from 'react'
import { airport, allZones } from './airports'
import { Sheet } from './Sheet'
import { zonedToIso } from './time'
import { supabase, type Trip } from './supabase'

function AirportField({ name, label }: { name: string; label: string }) {
  const [code, setCode] = useState('')
  const known = airport(code)
  return (
    <>
      <label>{label}<input name={name} required pattern="[A-Za-z]{3}" maxLength={3} title="Three-letter airport code, such as JFK"
        autoCapitalize="characters" placeholder="JFK" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
        {known && <small>{known.city}</small>}</label>
      {known ? <input type="hidden" name={`${name}Zone`} value={known.zone} />
        : code.length === 3 && <label>{code} time zone<select name={`${name}Zone`} required defaultValue="">
          <option value="" disabled>Choose</option>{allZones.map((z) => <option key={z}>{z}</option>)}</select></label>}
    </>
  )
}

export function FlightForm({ trip, day, onClose, onSaved }: { trip: Trip; day: string; onClose: () => void; onSaved: () => void }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const get = (k: string) => String(f.get(k) ?? '').trim()
    const number = get('number').toUpperCase().replace(/[\s-]+/g, '')
    const [from, to, departs] = [get('from'), get('to'), get('departs')]
    const flight = {
      flight_number: number, from_airport: from, to_airport: to,
      from_time_zone: get('fromZone'), to_time_zone: get('toZone'),
      departs_at: zonedToIso(departs, get('fromZone')), arrives_at: zonedToIso(get('arrives'), get('toZone')),
    }
    if (flight.arrives_at <= flight.departs_at) return setError('It lands before it takes off. Check the dates and local times.')
    setBusy(true)
    setError('')
    const [date, time] = departs.split('T')
    const added = await supabase.from('items').insert({
      trip_id: trip.id, kind: 'flight', status: 'booked', title: `${from} to ${to}`, day: date, start_time: time,
    }).select('id').single()
    if (added.error) { setBusy(false); return setError("Couldn't save the flight. Try again.") }
    const { error } = await supabase.from('flights').insert({ ...flight, item_id: added.data.id as string, trip_id: trip.id })
    if (error) {
      await supabase.from('items').delete().eq('id', added.data.id as string)
      setBusy(false)
      return setError("Couldn't save the flight. Check the flight number, then try again.")
    }
    onSaved()
  }

  return (
    <Sheet title="Add a flight" onClose={onClose}>
      <form onSubmit={(e) => void save(e)}>
        <fieldset disabled={busy}>
          <label className="wide">Flight number<input name="number" required placeholder="XX 1234" maxLength={9}
            pattern="[A-Za-z0-9]{2,3}[ \-]?[0-9]{1,4}[A-Za-z]?" title="Airline code and number, such as XX 1234" /></label>
          <AirportField name="from" label="From" />
          <AirportField name="to" label="To" />
          <label className="wide">Departs (local time)<input name="departs" type="datetime-local" required defaultValue={`${day}T09:00`} /></label>
          <label className="wide">Lands (local time there)<input name="arrives" type="datetime-local" required defaultValue={`${day}T11:00`} /></label>
        </fieldset>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="actions"><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save flight'}</button></div>
      </form>
    </Sheet>
  )
}
