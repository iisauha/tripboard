import { useEffect, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { Sheet } from '../Sheet'
import { supabase } from '../supabase'
import { clock, clockIn, dayCount, longDay, shortDay } from '../time'
import { sortDay } from '../trip/order'
import { travelModes } from '../trip/Timeline'
import type { TripView } from '../trip/view'
import { money } from './ExpensesCard'
import { nameOf, useSave } from './live'
import './print.css'

type Booking = { id: string; item_id: string; traveler_id: string; provider: string | null; confirmation_code: string | null; seat: string | null }
type Options = { notes: boolean; costs: boolean; planB: boolean; bookings: Booking[] }

// Builds a plain page that only shows on paper, then opens the print dialog.
export function PrintTrip({ view, onClose }: { view: TripView; onClose: () => void }) {
  const { busy, error, save } = useSave()
  const [page, setPage] = useState<Options | null>(null)

  useEffect(() => {
    if (!page) return
    const done = () => setPage(null)
    window.addEventListener('afterprint', done)
    window.print()
    return () => window.removeEventListener('afterprint', done)
  }, [page])

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    let bookings: Booking[] = []
    if (f.has('codes') && !await save(async () => {
      const { data, error } = await supabase.rpc('trip_reservations', { p_trip: view.trip.id })
      bookings = (data ?? []) as Booking[]
      return { error }
    }, "Couldn't load the booking codes. Try again, or print without them.")) return
    setPage({ notes: f.has('notes'), costs: f.has('costs'), planB: f.has('planB'), bookings })
  }
  return (
    <Sheet title="Print the trip" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <ul className="rows">{([['notes', 'Notes', true], ['planB', 'Plan B', true], ['costs', 'Costs', false], ['codes', 'Booking codes you can see', false]] as const).map(([name, label, on]) => (
          <li key={name}><label className="inline"><input type="checkbox" name={name} defaultChecked={on} /><span className="name">{label}
            {name === 'codes' && <small>Anyone who finds the paper could use them to change a booking.</small>}</span></label></li>))}</ul>
        <p className="hint">To save a PDF, choose it in the print window.</p>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="actions"><button className="primary" disabled={busy}>Print</button></div>
      </form>
      {page && createPortal(<Paper view={view} options={page} />, document.body)}
    </Sheet>
  )
}

function Paper({ view, options }: { view: TripView; options: Options }) {
  const { trip, items, flights } = view
  // A flight can leave before the first day or land after the last.
  const days = [...new Set([...view.days, ...items.flatMap((i) => i.day ?? [])])].sort()
  return (
    <div className="paper">
      <h1>{trip.title}</h1>
      <p>{longDay(trip.start_date)} to {longDay(trip.end_date)}, {dayCount(trip.start_date, trip.end_date)} days</p>
      {days.map((d) => {
        const stops = sortDay(items.filter((i) => i.day === d && (options.planB || i.plan === 'A')))
        if (!stops.length) return null
        return <section key={d}><h2>{longDay(d)}</h2>
          <table><tbody>{[...stops.filter((i) => i.plan === 'A'), ...stops.filter((i) => i.plan === 'B')].map((i) => {
            const flight = flights.find((f) => f.item_id === i.id)
            const mode = travelModes.find(([m]) => m === i.travel_mode)?.[1]
            return <tr key={i.id}>
              <td>{flight ? clockIn(flight.departs_at, flight.from_time_zone) : clock(i.start_time)}{!flight && i.end_time && <p>to {clock(i.end_time)}</p>}</td>
              <td><b>{i.title}</b>{i.plan === 'B' && ' (Plan B)'}{i.optional && ' (optional)'}
                {flight && <p>{flight.flight_number}, {flight.from_airport} to {flight.to_airport}, arrives {clockIn(flight.arrives_at, flight.to_time_zone)} on {shortDay(new Date(flight.arrives_at).toLocaleDateString('en-CA', { timeZone: flight.to_time_zone }))}</p>}
                {i.reserved_time && <p>Reserved for {clock(i.reserved_time)}</p>}
                {(mode || i.travel_minutes) && <p>Getting there: {[mode, i.travel_minutes && `${i.travel_minutes} min`, i.travel_note].filter(Boolean).join(', ')}</p>}
                {i.address && <p>{i.address}</p>}
                {options.costs && i.cost_per_person && i.currency && <p>{money(Number(i.cost_per_person), i.currency)} each</p>}
                {options.bookings.filter((b) => b.item_id === i.id).map((b) => <p key={b.id}>{nameOf(view, b.traveler_id)}: {[b.provider, b.confirmation_code, b.seat && `seat ${b.seat}`].filter(Boolean).join(', ')}</p>)}
                {options.notes && i.notes && <p className="papernotes">{i.notes}</p>}</td></tr>
          })}</tbody></table></section>
      })}
    </div>
  )
}
