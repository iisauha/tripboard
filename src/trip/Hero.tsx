import { Link } from 'react-router'
import { Cover } from '../Cover'
import { Initial } from '../Form'
import { Icon } from '../Icon'
import { Credit, photoOf } from '../places/PlacePhoto'
import { SlideBackdrop, SlideCover, useSlides } from '../places/rotation'
import { dayRange } from '../time'
import type { TripView } from './view'

export const Hero = ({ view: { trip, cover, cities, canEdit, members, open } }: { view: TripView }) => {
  const slides = useSlides(cities, !cover)
  return <>
    {(cover || slides.now?.photo_url) && <div className="backdrop" aria-hidden="true">
      {cover ? <img src={cover} alt="" /> : <SlideBackdrop slides={slides} />}</div>}
    <div className="hero">
      {cover ? <Cover image={cover} /> : <SlideCover slides={slides} name={trip.title} />}
      {canEdit && <button className="round editbutton" aria-label="Edit trip" onClick={() => open({ sheet: 'trip' })}><Icon name="edit" /></button>}
      <button className="who" aria-label={`People: ${members.map((m) => m.profiles?.display_name ?? 'Traveler').join(', ')}`} onClick={() => open({ sheet: 'people' })}>
        {members.slice(0, 3).map((m, n) => <Initial key={m.user_id} name={m.profiles?.display_name ?? 'Traveler'} n={n} />)}
        {members.length > 3 && <span>+{members.length - 3}</span>}</button>
      <Link to="/" className="round" aria-label="Back to your trips"><Icon name="close" /></Link>
      <div className="title">
        <h1>{trip.title}</h1>
        <p>{dayRange(trip.start_date, trip.end_date)}</p>
        {/* A line of its own, always as tall, so no button covers it and nothing moves when the photo changes. */}
        {!cover && cities.some(photoOf) && <div className="creditline"><Credit city={slides.now} named={cities.length > 1} /></div>}
      </div>
    </div>
  </>
}
