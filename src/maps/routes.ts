import type { TravelMode } from '../supabase'

// Google Maps links built from the itinerary order. They need no key and cost nothing.
// https://developers.google.com/maps/documentation/urls/get-started
// travel_mode is how you get to this stop from the one before it.
export type Stop = {
  title: string; address: string | null; lat?: number | null; lng?: number | null; travel_mode?: string | null
}
export type Leg<S extends Stop = Stop> = { url: string; mode: string; from: number; to: number; stops: S[] }

const GOOGLE_MODE: Record<string, string> = {
  walk: 'walking', bike: 'bicycling', taxi: 'driving', drive: 'driving', shuttle: 'driving', transit: 'transit', train: 'transit', ferry: 'transit',
}

const MAX_URL = 2048
// Start, end, and the stops between: 3 on phone browsers, 9 elsewhere.
export const PHONE_STOPS = 5
export const DESKTOP_STOPS = 11

export const hasPosition = <S extends Stop>(s: S): s is S & { lat: number; lng: number } => s.lat != null && s.lng != null

// The title is what the person typed ("Dinner!"), so Google never gets it as a place.
const point = (s: Stop) => hasPosition(s) ? `${s.lat},${s.lng}` : s.address?.trim() ?? ''

export function directionsUrl(stops: Stop[], mode: TravelMode) {
  const [first, ...rest] = stops.map(point)
  const last = rest.pop() ?? ''
  const q = new URLSearchParams({ api: '1', origin: first ?? '', destination: last, travelmode: GOOGLE_MODE[mode]! })
  if (rest.length) q.set('waypoints', rest.join('|'))
  return `https://www.google.com/maps/dir/?${q}`
}
export const legUrl = (from: Stop, to: Stop, mode: TravelMode) => directionsUrl([from, to], mode)

// Only stops with a position or an address can be routed. Two in a row at the
// same place ("check in", "rest") are one stop.
export function routeStops<S extends Stop>(items: S[]) {
  const usable = items.filter((s) => point(s))
  return usable.filter((s, i) => i === 0 || point(s) !== point(usable[i - 1]!))
}

// Splits a day into links that each start where the last one ended: when Google's
// stop limit is reached, and when the way of travelling changes. Transit directions
// take no stops in between, so they go two at a time. Pass a mode to use it all day
// instead of each stop's own.
export function routeLegs<S extends Stop>(items: S[], maxStops: number, allDay?: TravelMode): Leg<S>[] {
  const stops = routeStops(items)
  const modeTo = (i: number) => allDay ?? (GOOGLE_MODE[stops[i]!.travel_mode ?? ''] ? stops[i]!.travel_mode as TravelMode : 'walk')
  const legs: Leg<S>[] = []
  for (let from = 0; from < stops.length - 1;) {
    const mode = modeTo(from + 1)
    const google = GOOGLE_MODE[mode]!
    const size = google === 'transit' ? 2 : maxStops
    let to = from + 1
    let url = directionsUrl(stops.slice(from, to + 1), mode)
    while (to + 1 < stops.length && to - from + 1 < size && GOOGLE_MODE[modeTo(to + 1)] === google) {
      const longer = directionsUrl(stops.slice(from, to + 2), mode)
      if (longer.length > MAX_URL) break
      url = longer
      to++
    }
    legs.push({ url, mode: google, from: from + 1, to: to + 1, stops: stops.slice(from, to + 1) })
    from = to
  }
  return legs
}

// Straight-line distance plus 30% for real streets, at 4.8 km/h. A rough guide,
// so label it as an estimate. Null when either place has no position.
export function legEstimate(a: Stop, b: Stop) {
  if (!hasPosition(a) || !hasPosition(b)) return null
  const rad = Math.PI / 180
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2
  const km = 2 * 6371 * Math.asin(Math.sqrt(h)) * 1.3
  return { km, walkMinutes: Math.round(km / 4.8 * 60) }
}
