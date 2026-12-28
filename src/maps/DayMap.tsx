import { lazy, Suspense, useEffect, useEffectEvent, useState } from 'react'
import type { DayStop } from './dayRoute.ts'
import { findStop } from './places'
import { hasPosition, placeText, type Stop } from './routes'
import './maps.css'

// The map library is large, so it only loads once someone opens the map.
const MapCanvas = lazy(() => import('./MapCanvas'))

type Spot = { lat: number; lng: number }
export type Placed = { stop: Stop; spot: Spot }[]

// Pass dayRoute's stops, so the pins are numbered like the route. A stop that only has an
// address is looked up when the map opens. onFound gets the ones worth saving, all at once,
// so they are never looked up again.
export function DayMap({ stops, onFound }: { stops: DayStop[]; onFound?: (placed: Placed) => void }) {
  // null: looked for and not found.
  const [found, setFound] = useState<Record<string, Spot | null>>({})
  const unplaced = JSON.stringify([...new Set(stops.filter((s) => !hasPosition(s)).map(placeText))])
  const near = stops.find((s) => !s.airport && hasPosition(s)) ?? stops.find(hasPosition)
  const lat = near?.lat ?? undefined, lng = near?.lng ?? undefined

  // A spot found for a vague address, such as only a street or a part of town, is a guess. It
  // would replace the address in Google Maps links, so it only goes on this map.
  const keep = useEffectEvent((spots: Map<string, Spot>) => {
    const placed = stops.flatMap((stop) => {
      const text = placeText(stop), spot = hasPosition(stop) ? undefined : spots.get(text)
      return spot && !stop.airport && placeText({ ...stop, ...spot }) === text ? [{ stop, spot }] : []
    })
    if (placed.length) onFound?.(placed)
  })

  useEffect(() => {
    const ctl = new AbortController()
    void (async () => {
      const spots = new Map<string, Spot>()
      for (const text of JSON.parse(unplaced) as string[]) {
        const spot = await findStop(text, lat === undefined || lng === undefined ? undefined : { lat, lng }, ctl.signal).catch(() => null)
        if (ctl.signal.aborted) return
        setFound((f) => ({ ...f, [text]: spot }))
        if (spot) spots.set(text, spot)
      }
      keep(spots)
    })()
    return () => ctl.abort()
  }, [unplaced, lat, lng])

  if (!stops.length) return null
  const placed = stops.map((s, i) => ({ label: String(i + 1), title: s.label ?? s.title, spot: hasPosition(s) ? { lat: s.lat, lng: s.lng } : found[placeText(s)] }))
  const pins = placed.flatMap(({ spot, ...p }) => spot ? [{ ...p, ...spot }] : [])
  const looking = placed.filter((p) => p.spot === undefined).length
  const missing = placed.filter((p) => p.spot === null)
  return <>
    {pins.length > 0 ? <Suspense fallback={<div className="daymap" />}><MapCanvas pins={pins} /></Suspense> : looking > 0 && <div className="daymap" />}
    {looking > 0 ? <p className="maphint" role="status">Finding {looking === 1 ? '1 more stop' : `${looking} more stops`}…</p>
      : missing.length > 0 && <p className="maphint">Not on the map: {missing.map((p) => `${p.label}. ${p.title}`).join(', ')}. Open it and use Find to choose the place.</p>}
  </>
}
