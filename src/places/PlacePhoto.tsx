import { useState } from 'react'
import type { City } from './cities'
import { PlaceArt } from './PlaceArt'
import { small } from './photos'
import './places.css'

export type Shown = { url: string; page: string; credit: string }
export const photoOf = (city: City | undefined): Shown | null =>
  city?.photo_url && city.photo_page && city.photo_credit ? { url: city.photo_url, page: city.photo_page, credit: city.photo_credit } : null

// The place's photo, or a drawing made for its name when there is none or it won't load.
export function PlacePhoto({ city, name, size }: { city?: City; name: string; size?: 'small' }) {
  const [broken, setBroken] = useState('')
  const url = photoOf(city)?.url
  if (!url || broken === url) return <PlaceArt name={city?.name ?? name} />
  return <img className="cover" src={size === 'small' ? small(url) : url} alt="" decoding="async" onError={() => setBroken(url)} />
}

// The licences ask for the author's name and a link wherever a photo shows.
// `named` adds the place, for a cover that changes between places.
export function Credit({ city, named }: { city?: City; named?: boolean }) {
  const photo = photoOf(city)
  return photo && <a className="credit" href={photo.page} target="_blank" rel="noopener noreferrer"
    title={`${photo.credit}. Cropped to fit. Opens the photo's page on Wikimedia Commons.`}>{named && <b>{city!.name}</b>}Photo: {photo.credit}</a>
}
