import { shortDay } from '../time'
import type { TripView } from '../trip/view'
import { citiesOn, cityOn } from './cities'
import { Credit, PlacePhoto } from './PlacePhoto'
import './places.css'

// The place you're in that day, at the top of the day. With `after`, only when it changes.
export function CityHead({ day, after, view }: { day: string; after?: string; view: TripView }) {
  const city = cityOn(view.cities, day)
  if (!city || (after && cityOn(view.cities, after)?.id === city.id)) return null
  const left = citiesOn(view.cities, day).at(-2)
  const moving = left && city.arrive_on === day
  return (
    <div className="cityhead">
      <PlacePhoto city={city} name={city.name} />
      <Credit city={city} />
      <b>{moving ? `${left.name} to ${city.name}` : city.name}</b>
      <span>{[city.arrive_on, city.leave_on].filter((d) => d !== null).map(shortDay).join(' to ')}</span>
    </div>
  )
}
