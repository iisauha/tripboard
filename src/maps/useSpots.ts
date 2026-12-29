import { useEffect, useEffectEvent, useState } from 'react'
import type { DayStop } from './dayRoute.ts'
import { findStop } from './places'
import { hasPosition, placeText, type Stop } from './routes'

export type Spot = { lat: number; lng: number }
export type Placed = { stop: DayStop; spot: Spot }[]

// A spot found for a vague address, such as only a street or a part of town, is a guess. It
// would replace the address in Google Maps links, so it is never saved.
export const worthSaving = (stops: DayStop[], spots: Map<string, Spot>): Placed => stops.flatMap((stop) => {
  const text = placeText(stop), spot = hasPosition(stop) ? undefined : spots.get(text)
  return spot && !stop.airport && placeText({ ...stop, ...spot }) === text ? [{ stop, spot }] : []
})

// Kept until the app is closed, so no address is asked for twice. null: not found.
const known = new Map<string, Spot | null>()
const SETTLE = 1500 // Swiping past a day asks for nothing.

// Where the open day's stops are when only their address is saved, so the travel lines can say
// about how long. The good ones are saved, like on the day's map. Off while that map is open,
// since it does the same.
export function useSpots(stops: DayStop[], on: boolean, onFound: (placed: Placed) => void) {
  const [, redraw] = useState(0)
  const missing = JSON.stringify(on ? [...new Set(stops.filter((s) => !hasPosition(s)).map(placeText))].filter((t) => t && !known.has(t)) : [])
  const near = stops.find((s) => !s.airport && hasPosition(s)) ?? stops.find(hasPosition)
  const lat = near?.lat ?? undefined, lng = near?.lng ?? undefined
  const keep = useEffectEvent((spots: Map<string, Spot>) => {
    const placed = worthSaving(stops, spots)
    if (placed.length) onFound(placed)
  })
  useEffect(() => {
    const texts = JSON.parse(missing) as string[]
    if (!texts.length) return
    const ctl = new AbortController()
    const timer = window.setTimeout(() => void (async () => {
      const good = new Map<string, Spot>()
      const all = new Map<string, Spot | null>()
      for (const text of texts) {
        // Without an answer, such as offline, it is asked for again another time.
        const spot = await findStop(text, lat === undefined || lng === undefined ? undefined : { lat, lng }, ctl.signal).catch(() => undefined)
        if (ctl.signal.aborted) return
        if (spot === undefined) break
        all.set(text, spot && { lat: spot.lat, lng: spot.lng })
        if (spot && !spot.rough) good.set(text, { lat: spot.lat, lng: spot.lng })
      }
      for (const [text, spot] of all) known.set(text, spot)
      redraw((n) => n + 1)
      keep(good)
    })(), SETTLE)
    return () => { window.clearTimeout(timer); ctl.abort() }
  }, [missing, lat, lng])
}
export const locate = <S extends Stop>(s: S): S => {
  const spot = hasPosition(s) ? null : known.get(placeText(s))
  return spot ? { ...s, ...spot } : s
}
