import { lazy, Suspense } from 'react'
import { hasPosition, routeStops, type Stop } from './routes'
import './maps.css'

// The map library is large, so it only loads on a day that has pins.
const MapCanvas = lazy(() => import('./MapCanvas'))

// Pass the day's Plan A items in order. Pins are numbered like the stops in DayRoute.
export function DayMap({ items }: { items: Stop[] }) {
  const stops = routeStops(items)
  const pins = stops.flatMap((s, i) => hasPosition(s) ? [{ label: String(i + 1), title: s.title, lat: s.lat, lng: s.lng }] : [])
  const missing = stops.length - pins.length
  if (!stops.length) return null
  return <>
    {pins.length > 0 && <Suspense fallback={<div className="daymap" />}><MapCanvas pins={pins} /></Suspense>}
    {missing > 0 && <p className="maphint">{missing === 1 ? '1 stop has' : `${missing} stops have`} an address but no pin. Open it and use Find a place to add one.</p>}
  </>
}
