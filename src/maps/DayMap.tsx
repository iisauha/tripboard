import { lazy, Suspense } from 'react'
import type { DayStop } from './dayRoute.ts'
import { hasPosition } from './routes'
import './maps.css'

// The map library is large, so it only loads on a day that has pins.
const MapCanvas = lazy(() => import('./MapCanvas'))

// Pass dayRoute's stops, so the pins are numbered like the route. Airports have no pin.
export function DayMap({ stops }: { stops: DayStop[] }) {
  const pins = stops.flatMap((s, i) => hasPosition(s) ? [{ label: String(i + 1), title: s.title, lat: s.lat, lng: s.lng }] : [])
  const missing = stops.filter((s) => !s.airport && !hasPosition(s)).length
  if (!stops.length) return null
  return <>
    {pins.length > 0 && <Suspense fallback={<div className="daymap" />}><MapCanvas pins={pins} /></Suspense>}
    {missing > 0 && <p className="maphint">{missing === 1 ? '1 stop has' : `${missing} stops have`} an address but no pin. Open it and use Find a place to add one.</p>}
  </>
}
