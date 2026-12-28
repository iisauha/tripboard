import { Link } from 'react-router'
import { Cover, Flags } from '../Cover'
import { Initial } from '../Form'
import { Icon } from '../Icon'
import { Credit } from '../places/PlacePhoto'
import { SlideBackdrop, SlideCover, useSlides } from '../places/rotation'
import { countdown, dayCount, dayRange } from '../time'
import type { TripView } from './view'

export const Hero = ({ view: { trip, cover, cities, canEdit, members, open } }: { view: TripView }) => {
  const slides = useSlides(cities, !cover)
  return <>
    {(cover || slides.now?.photo_url) && <div className="backdrop" aria-hidden="true">
      {cover ? <img src={cover} alt="" /> : <SlideBackdrop slides={slides} />}</div>}
    <div className="hero">
      {cover ? <Cover image={cover} /> : <><SlideCover slides={slides} name={trip.title} /><Credit city={slides.now} named={cities.length > 1} /></>}
      {canEdit && <button className="round editbutton" aria-label="Edit trip" onClick={() => open({ sheet: 'trip' })}><Icon name="edit" /></button>}
      <button className="who" aria-label={`People: ${members.map((m) => m.profiles?.display_name ?? 'Traveler').join(', ')}`} onClick={() => open({ sheet: 'people' })}>
        {members.slice(0, 3).map((m, n) => <Initial key={m.user_id} name={m.profiles?.display_name ?? 'Traveler'} n={n} />)}
        {members.length > 3 && <span>+{members.length - 3}</span>}</button>
      <Link to="/" className="round" aria-label="Back to your trips"><Icon name="close" /></Link>
      <div className="title">
        <Flags countries={trip.countries ?? []} />
        <h1>{trip.title}</h1>
        {(cities.length > 0 || canEdit) && <button className="route" onClick={() => open({ sheet: 'places' })}>
          {cities.map((c) => c.name).join(', ') || 'Add destinations'}</button>}
        <p><strong>{countdown(trip.start_date, trip.end_date)} • {dayCount(trip.start_date, trip.end_date)}-day trip</strong></p>
        <p>{dayRange(trip.start_date, trip.end_date)}</p>
      </div>
    </div>
  </>
}
