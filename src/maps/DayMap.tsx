import { lazy, Suspense, useEffect, useEffectEvent, useState } from 'react'
import type { DayStop } from './dayRoute.ts'
import { findStop } from './places'
import { hasPosition, placeText, type Stop } from './routes'
import './maps.css'

// The map library is large, so it only loads once someone opens the map.
const MapCanvas = lazy(() => import('./MapCanvas'))

type Spot = { lat: number; lng: number }
type Found = Spot & { rough: boolean }
export type Placed = { stop: Stop; spot: Spot }[]

// Pass dayRoute's stops, so the pins are numbered like the route. A stop that only has an
// address is looked up when the map opens. onFound gets the ones worth saving, all at once,
// so they are never looked up again. handPlace gives the way to save a spot someone taps.
export function DayMap({ stops, onFound, handPlace }: {
  stops: DayStop[]; onFound?: (placed: Placed) => void; handPlace?: (stop: DayStop) => ((spot: Spot) => Promise<boolean>) | undefined
}) {
  // null: looked for and not found.
  const [found, setFound] = useState<Record<string, Found | null>>({})
  // The stop someone is putting on the map by hand, and where they tapped.
  const [placing, setPlacing] = useState<{ save: (spot: Spot) => Promise<boolean>; label: string; title: string; at?: Spot }>()
  const [saving, setSaving] = useState<'busy' | 'failed'>()
  async function place(save: (spot: Spot) => Promise<boolean>, at: Spot) {
    setSaving('busy')
    const saved = await save(at).catch(() => false)
    setSaving(saved ? undefined : 'failed')
    if (saved) setPlacing(undefined)
  }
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
        if (spot && !spot.rough) spots.set(text, { lat: spot.lat, lng: spot.lng })
      }
      keep(spots)
    })()
    return () => ctl.abort()
  }, [unplaced, lat, lng])

  if (!stops.length) return null
  const placed = stops.map((s, i) => ({ stop: s, label: String(i + 1), title: s.label ?? s.title, spot: hasPosition(s) ? { lat: s.lat, lng: s.lng, rough: false } : found[placeText(s)] }))
  const pins = placed.flatMap(({ spot, label, title }) => spot ? [{ label, title, ...spot }] : [])
  const looking = placed.filter((p) => p.spot === undefined).length
  const unsure = placed.filter((p) => p.spot === null || p.spot?.rough)
  return <>
    {pins.length > 0 ? <Suspense fallback={<div className="daymap" />}>
      <MapCanvas pins={pins} placing={placing?.label} onTap={(at) => setPlacing((p) => p && { ...p, at })} />
    </Suspense> : looking > 0 && <div className="daymap" />}
    {placing ? <div className="maphint handplace"><span role="status">{saving === 'failed' ? "Couldn't save. Try again." : placing.at ? 'Tap again to move it.' : `Tap the map where ${placing.title} is.`}</span>
      <button type="button" onClick={() => { setPlacing(undefined); setSaving(undefined) }}>Cancel</button>
      {placing.at && <button type="button" disabled={saving === 'busy'} onClick={() => void place(placing.save, placing.at!)}>Save</button>}</div>
      : looking > 0 ? <p className="maphint" role="status">Finding {looking === 1 ? '1 more stop' : `${looking} more stops`}…</p>
        : unsure.map(({ stop, label, title, spot }) => {
          // Without any pin there is no map to tap.
          const save = pins.length > 0 && !stop.airport ? handPlace?.(stop) : undefined
          return <div key={label} className="maphint handplace">
            <span>{label}. {title}: {spot ? 'only the street was found' : 'not found on the map'}</span>
            {save && <button type="button" aria-label={`Place ${title} on the map`} onClick={() => setPlacing({ save, label, title })}>Place it</button>}</div>
        })}
  </>
}
