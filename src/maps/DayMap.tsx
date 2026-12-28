import { lazy, Suspense, useEffect, useState } from 'react'
import type { DayStop } from './dayRoute.ts'
import { findStop } from './places'
import { hasPosition, placeText } from './routes'
import './maps.css'

// The map library is large, so it only loads once someone opens the map.
const MapCanvas = lazy(() => import('./MapCanvas'))

type Spot = { lat: number; lng: number }
const PAUSE = 1100 // the free search services allow one question a second

// Pass dayRoute's stops, so the pins are numbered like the route. A stop that only has an
// address is looked up when the map opens. Nothing is saved, so an edit is never overwritten.
export function DayMap({ stops }: { stops: DayStop[] }) {
  // null: looked for and not found.
  const [found, setFound] = useState<Record<string, Spot | null>>({})
  const unplaced = JSON.stringify([...new Set(stops.filter((s) => !hasPosition(s)).map(placeText))])
  const near = stops.find((s) => !s.airport && hasPosition(s)) ?? stops.find(hasPosition)
  const lat = near?.lat ?? undefined, lng = near?.lng ?? undefined

  useEffect(() => {
    const ctl = new AbortController()
    void (async () => {
      for (const text of JSON.parse(unplaced) as string[]) {
        const spot = await findStop(text, lat === undefined || lng === undefined ? undefined : { lat, lng }, ctl.signal).catch(() => null)
        if (ctl.signal.aborted) return
        setFound((f) => ({ ...f, [text]: spot }))
        await new Promise((done) => setTimeout(done, PAUSE))
        if (ctl.signal.aborted) return
      }
    })()
    return () => ctl.abort()
  }, [unplaced, lat, lng])

  if (!stops.length) return null
  const placed = stops.map((s, i) => ({ label: String(i + 1), title: s.title, spot: hasPosition(s) ? { lat: s.lat, lng: s.lng } : found[placeText(s)] }))
  const pins = placed.flatMap(({ spot, ...p }) => spot ? [{ ...p, ...spot }] : [])
  const looking = placed.filter((p) => p.spot === undefined).length
  const missing = placed.filter((p) => p.spot === null)
  return <>
    {pins.length > 0 ? <Suspense fallback={<div className="daymap" />}><MapCanvas pins={pins} /></Suspense> : looking > 0 && <div className="daymap" />}
    {looking > 0 ? <p className="maphint" role="status">Finding {looking === 1 ? '1 more stop' : `${looking} more stops`}…</p>
      : missing.length > 0 && <p className="maphint">Not on the map: {missing.map((p) => `${p.label}. ${p.title}`).join(', ')}. Open it and use Find to choose the place.</p>}
  </>
}
