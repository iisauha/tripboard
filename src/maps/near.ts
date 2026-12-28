import type { Item } from '../supabase'
import { cityOn, type City } from '../places/cities.ts'
import type { Near } from './places.ts'
import { hasPosition } from './routes.ts'

const spot = (i: Item | undefined): Near => i && hasPosition(i) ? { lat: i.lat, lng: i.lng } : undefined

// Where to look first for a place on that day: around the day's other events, or else in the
// city the trip is in then. Without either, around anything the trip already has.
export function nearOn(day: string, items: Item[], cities: City[]): Near {
  const placed = items.filter(hasPosition)
  const that = day ? placed.find((i) => i.day === day) : undefined
  if (that) return spot(that)
  const city = cityFor(day, cities)
  if (!city) return spot(placed[0])
  return spot(placed.find((i) => i.day && cityOn(cities, i.day)?.name === city)) ?? { city }
}

// What someone typed, as an address Google Maps can find: with that day's city, unless it names one.
export function typedAddress(text: string, city: string | undefined) {
  const has = !city || text.includes(',') || text.toLowerCase().includes(city.toLowerCase())
  return (has ? text : `${text}, ${city}`).slice(0, 300)
}
export const cityFor = (day: string, cities: City[]) => ((day && cityOn(cities, day)) || (cities.length === 1 ? cities[0] : undefined))?.name
