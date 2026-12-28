import type { TravelMode } from '../supabase'

// Google Maps links built from the itinerary order. They need no key and cost nothing.
// https://developers.google.com/maps/documentation/urls/get-started
// travel_mode is how you get to this stop from the one before it.
export type Stop = {
  title: string; place_name?: string | null; address: string | null; lat?: number | null; lng?: number | null; travel_mode?: string | null
}
export type Leg<S extends Stop = Stop> = { url: string; from: number; to: number; stops: S[] }

const GOOGLE_MODE: Record<string, string> = {
  walk: 'walking', bike: 'bicycling', taxi: 'driving', drive: 'driving', shuttle: 'driving', transit: 'transit', train: 'transit', ferry: 'transit',
}

const MAX_URL = 2048
// Start, end, and the stops between: 3 on phone browsers, 9 on computers and in the app.
export const PHONE_STOPS = 5
export const MOST_STOPS = 11

export const hasPosition = <S extends Stop>(s: S): s is S & { lat: number; lng: number } => s.lat != null && s.lng != null

// Words for what you do there, not where it is. Google can take "Rest at the hotel" for a
// different hotel, so these are never sent as a place's name.
const DOING = String.raw`breakfast|brunch|lunch|dinner|supper|snacks?|drinks?|coffee|meal|eat|rest|relax|nap|sleep|walk|stroll|head|go|back|return|drive|ride|taxi|uber|bus|train|metro|visit|tour|explore|shopping|check[ -]?in|check[ -]?out|drop|pick|meet|stop|free time|hotel|airbnb|hostel|flat|apartment|home|stay|sunset|sunrise`
const LEAD = new RegExp(String.raw`^(?:(?:${DOING})\b.*?(?:\s(?:at|to|in)\s|\s?@\s?)|visit\s+)(?:the\s+)?`, 'i')
const ONLY_DOING = new RegExp(String.raw`\b(?:${DOING})\b`, 'i')

// "Carrer Example 12", "12 Example St", "12, Example St" and "Cafe, 12 Example St" have a house
// number. "75001 Paris", "5th Avenue" and "Paris 7e" don't. A number over 999 counts only
// where postcodes come last, because elsewhere it may be a postcode.
// Postcodes in two parts, such as "4000-001 Porto", are taken out first.
const SPLIT_POSTCODE = /(^|,)\s*(?:\d{4,5}-\d{3}|\d{3}-\d{4}|\d{2}-\d{3}|\d{3} \d{2})(?=\s+\p{L}|\s*(?:,|$))/gu
export function hasHouseNumber(address: string) {
  const start = address.replace(SPLIT_POSTCODE, '$1').split(',').slice(0, 2).join(',')
  return /\b\d{1,3}(?!\s?(?:er|e|è|ème|th|st|nd|rd|º|ª)(?![a-z]))[a-d]?\b/i.test(start)
    || (/\b(?:USA|United States|Canada)\s*$/i.test(address) && /(?:^|,\s*)\d{4,5}\s+[a-z]/i.test(start))
}

// OpenStreetMap writes "48, Example Street, Quarter, District, City, Region, 75004, Country".
// Google read a long one as the wrong house, so keep the street, postcode and country.
function shorter(address: string) {
  const parts = address.split(',').map((p) => p.trim()).filter(Boolean)
  if (!/^\d+[a-z]?$/i.test(parts[0] ?? '') || parts.length < 3) return parts.join(', ')
  const [number, street, ...area] = parts
  const short = area.length > 3 && /\d/.test(area.at(-2)!) ? area.slice(-2) : area
  return [`${number} ${street}`, ...short].join(', ')
}

// What Google Maps gets for a stop, so it shows a real place and not a dropped pin. A full
// address is enough. One that only names the area needs the place's name too. Coordinates
// are left for stops where neither would be sure to find the right spot.
export function placeText(s: Stop) {
  const address = s.address?.trim() ?? ''
  const spot = hasPosition(s) ? `${s.lat},${s.lng}` : ''
  if (!address) return spot
  if (hasHouseNumber(address)) {
    // "12 Example St" with no town could be anywhere, so the exact spot is safer.
    const full = shorter(address)
    return full.includes(',') || !spot ? full : spot
  }
  const name = (s.place_name || s.title).trim().replace(LEAD, '')
  if (name && address.toLowerCase().startsWith(name.toLowerCase())) return address
  // "Hotel Example" is a name, "the hotel" isn't.
  if (!name || ONLY_DOING.test(name.replace(/\b(?:Hotel|Hostel)\s+(?=\p{Lu})/gu, ''))) return spot || address
  return `${name}, ${address}`
}

// The address an event keeps once its name can be anything: with the place's name in it when it
// would otherwise only name the area, so the street is never lost.
export const fullAddress = (name: string, address: string) =>
  (hasHouseNumber(address) ? address : placeText({ title: name, address })).slice(0, 300)

export const samePlace = (a: Stop, b: Stop) => hasPosition(a) && hasPosition(b)
  ? a.lat === b.lat && a.lng === b.lng
  : placeText(a) === placeText(b) || Boolean(a.address?.trim() && a.address.trim() === b.address?.trim())

export function directionsUrl(stops: Stop[], mode: TravelMode) {
  const [first, ...rest] = stops.map(placeText)
  const last = rest.pop() ?? ''
  const q = new URLSearchParams({ api: '1', origin: first ?? '', destination: last, travelmode: GOOGLE_MODE[mode]! })
  if (rest.length) q.set('waypoints', rest.join('|'))
  return `https://www.google.com/maps/dir/?${q}`
}
export const legUrl = (from: Stop, to: Stop, mode: TravelMode) => directionsUrl([from, to], mode)

// Only stops with a position or an address can be routed. Two in a row at the
// same place ("check in", "rest") are one stop.
export function routeStops<S extends Stop>(items: S[]) {
  const usable = items.filter((s) => placeText(s))
  return usable.filter((s, i) => i === 0 || !samePlace(s, usable[i - 1]!))
}

// Splits a route into links that each start where the last one ended, when it has more
// stops than one link takes. Transit directions take none in between, so they go two at a time.
export function routeParts<S extends Stop>(items: S[], maxStops: number, mode: TravelMode): Leg<S>[] {
  const stops = routeStops(items)
  const size = GOOGLE_MODE[mode] === 'transit' ? 2 : maxStops
  const parts: Leg<S>[] = []
  for (let from = 0; from < stops.length - 1;) {
    let to = Math.min(from + size, stops.length) - 1
    let url = directionsUrl(stops.slice(from, to + 1), mode)
    while (url.length > MAX_URL && to > from + 1) url = directionsUrl(stops.slice(from, --to + 1), mode)
    parts.push({ url, from: from + 1, to: to + 1, stops: stops.slice(from, to + 1) })
    from = to
  }
  return parts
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

// A rough length from the distance alone: the time to get going, then a usual speed. It knows no
// traffic or timetables, so it is a starting point someone can change.
const PACE: Record<TravelMode, [start: number, kmPerHour: number]> = {
  walk: [0, 4.8], bike: [0, 14], taxi: [5, 45], drive: [5, 45], shuttle: [10, 35], transit: [10, 25], train: [10, 40], ferry: [15, 25],
}
export function travelMinutes(a: Stop, b: Stop, mode: TravelMode) {
  const far = legEstimate(a, b)
  if (!far) return null
  const [start, speed] = PACE[mode]
  return Math.max(5, Math.round((start + far.km / speed * 60) / 5) * 5)
}
