import { Link } from 'react-router'
import { Cover } from '../Cover'
import { Icon } from '../Icon'
import { countdown, dayCount, shortDay } from '../time'
import type { TripView } from './view'

export const Hero = ({ view: { trip } }: { view: TripView }) => (
  <div className="hero">
    <Cover />
    <Link to="/" className="round" aria-label="Back to your trips"><Icon name="close" /></Link>
    <div className="title">
      <h1>{trip.title}</h1>
      <p><strong>{countdown(trip.start_date, trip.end_date)}, {dayCount(trip.start_date, trip.end_date)}-day trip</strong></p>
      <p>{shortDay(trip.start_date)} to {shortDay(trip.end_date)}</p>
    </div>
  </div>
)
