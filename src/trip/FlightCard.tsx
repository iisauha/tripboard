import { airport } from '../airports'
import { Icon } from '../Icon'
import { clockIn, duration } from '../time'
import type { Flight } from '../supabase'
import type { TripView } from './view'

export const FlightCard = ({ f }: { f: Flight }) => (
  <article className="card flightcard">
    <div><span>{airport(f.from_airport)?.city ?? ' '}</span><strong>{f.from_airport}</strong><span>{clockIn(f.departs_at, f.from_time_zone)}</span></div>
    <div className="path"><span>{f.flight_number}</span><i><Icon name="flight" /></i><span>{duration(f.departs_at, f.arrives_at)}</span></div>
    <div><span>{airport(f.to_airport)?.city ?? ' '}</span><strong>{f.to_airport}</strong><span>{clockIn(f.arrives_at, f.to_time_zone)}</span></div>
  </article>
)

export function NextFlight({ view }: { view: TripView }) {
  const now = new Date().toISOString()
  const next = view.flights.find((f) => f.arrives_at > now)
  return next ? <FlightCard f={next} /> : null
}

export function AllFlights({ view: { flights } }: { view: TripView }) {
  if (flights.length < 2) return null
  return <section><h2 className="over">All flights</h2>{flights.map((f) => <FlightCard key={f.item_id} f={f} />)}</section>
}
