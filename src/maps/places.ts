// Place search on free OpenStreetMap services with no key: Photon first, then Nominatim
// when it doesn't answer or finds nothing nearby. Both public servers are for occasional use, so nothing is sent on
// typing, only when someone asks for a search. Photon allows "very occasional searches",
// Nominatim forbids suggestions and needs the referrer.
// https://github.com/komoot/photon
// https://operations.osmfoundation.org/policies/nominatim/
import { looksLikeLink } from './links.ts'
import { hasHouseNumber } from './routes.ts'

export type Place = { title: string; address: string; lat: number; lng: number }
type Feature = { geometry?: { coordinates?: unknown }; properties?: Record<string, unknown> }

type Spot = { lat: number; lng: number }
// Around a spot, or in a city that is only known by name.
export type Near = Spot | { city: string } | undefined

const seen = new Map<string, Place[]>()

export function fromPhoton(f: Feature): Place | null {
  const at = f.geometry?.coordinates
  if (!Array.isArray(at) || typeof at[0] !== 'number' || typeof at[1] !== 'number') return null
  const p = (k: string) => typeof f.properties?.[k] === 'string' ? f.properties[k] as string : ''
  const street = [p('street'), p('housenumber')].filter(Boolean).join(' ')
  const town = [p('postcode'), p('city')].filter(Boolean).join(' ')
  const parts = [street, town || p('state'), p('country')].filter(Boolean)
  const title = p('name') || street || p('city')
  return title ? { title: title.slice(0, 200), address: parts.join(', ').slice(0, 300), lat: at[1], lng: at[0] } : null
}

type Found = { lat?: string; lon?: string; name?: string; display_name?: string }
export function fromNominatim(r: Found): Place | null {
  const lat = Number(r.lat), lng = Number(r.lon)
  const all = r.display_name ?? ''
  const title = r.name || all.split(',')[0]!.trim()
  if (!title || !r.lat || !r.lon || Number.isNaN(lat) || Number.isNaN(lng)) return null
  const address = all.startsWith(`${title}, `) ? all.slice(title.length + 2) : all
  return { title: title.slice(0, 200), address: address.slice(0, 300), lat, lng }
}

async function get(url: string, signal: AbortSignal): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]), credentials: 'omit' })
  if (!res.ok) throw new Error(`Place search failed: ${res.status}`)
  return res.json()
}

// Each service asks for at most one question a second, whichever screen is asking.
const GAP = 1100
const free: Record<string, number> = {}
async function ask(url: string, signal: AbortSignal) {
  const { host } = new URL(url)
  const wait = (free[host] ?? 0) - Date.now()
  free[host] = Math.max(free[host] ?? 0, Date.now()) + GAP
  if (wait > 0) await new Promise((done) => setTimeout(done, wait))
  signal.throwIfAborted()
  return get(url, signal)
}

const listed = (places: (Place | null)[]) => places.filter((x) => x !== null)
const box = ({ lat, lng }: Spot, sides: [number, number][]) => sides.map(([x, y]) => [lng + x, lat + y].map((n) => n.toFixed(1)).join(',')).join(',')

async function photon(q: string, spot: Spot | undefined, signal: AbortSignal, kind?: string) {
  const params = new URLSearchParams({ q, limit: '10', lang: 'en', ...(spot && { lat: String(spot.lat), lon: String(spot.lng) }), ...(kind && { osm_tag: `:${kind}` }) })
  const body = await ask(`https://photon.komoot.io/api/?${params}`, signal) as { features?: Feature[] }
  return listed((body.features ?? []).map(fromPhoton))
}
async function nominatim(q: string, spot: Spot | undefined, only: boolean, signal: AbortSignal) {
  const params = new URLSearchParams({ q, limit: '10', format: 'jsonv2', 'accept-language': 'en',
    ...(spot && { viewbox: box(spot, [[-NEARBY, NEARBY], [NEARBY, -NEARBY]]) }), ...(spot && only && { bounded: '1' }) })
  return listed((await ask(`https://nominatim.openstreetmap.org/search?${params}`, signal) as Found[]).map(fromNominatim))
}

const NEARBY = 0.5 // degrees, about 50 km
const isNear = (p: Spot, spot: Spot) => Math.abs(p.lat - spot.lat) <= NEARBY && Math.abs(p.lng - spot.lng) <= NEARBY

// An English word for the kind of place, which its real name often says in another language or
// leaves out: "Boqueria market". The map data has its own word for each.
const KINDS: Record<string, string> = {
  market: 'marketplace', restaurant: 'restaurant', cafe: 'cafe', bar: 'bar', museum: 'museum', park: 'park',
  church: 'place_of_worship', cathedral: 'place_of_worship', tower: 'tower', hotel: 'hotel', beach: 'beach',
}
function withoutKind(q: string) {
  const words = q.split(/\s+/), at = words.findIndex((w) => KINDS[plain(w)])
  const rest = words.filter((_, i) => i !== at).join(' ')
  return at >= 0 && rest.length > 2 ? { rest, kind: KINDS[plain(words[at]!)]! } : null
}
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

const cities = new Map<string, Spot | undefined>()
async function spotOf(near: Near, signal: AbortSignal) {
  if (!near) return
  let at: Spot | undefined
  if (!('city' in near)) at = near
  else if (cities.has(near.city)) return cities.get(near.city)
  else if (looksLikeLink(near.city)) return
  else {
    // Without the city the search still works, only without knowing what is near.
    try { [at] = await nominatim(near.city, undefined, false, signal) } catch { signal.throwIfAborted(); return }
  }
  // A rough area is enough, and keeps the exact place, such as where someone stays, private.
  const rough = at && { lat: Math.round(at.lat * 10) / 10, lng: Math.round(at.lng * 10) / 10 }
  if ('city' in near) cities.set(near.city, rough)
  return rough
}

// Nearby places first, then the rest in the order the service gave them. `loose` also tries
// without the word for the kind of place, for when someone picks from the results.
export async function searchPlaces(text: string, near: Near, signal: AbortSignal, loose = true) {
  const q = text.trim()
  // Checked here too, so no screen can send one, such as the day map with a saved address.
  if (looksLikeLink(q)) return []
  const spot = await spotOf(near, signal)
  const key = `${q}|${spot?.lat}|${spot?.lng}|${loose}`
  const known = seen.get(key)
  if (known) return known

  const enough = (places: Place[]) => (spot ? places.some((p) => isNear(p, spot)) : places.length > 0)
  let found: Place[] = [], answered = false
  const add = async (more: Promise<Place[]>) => {
    try { found = [...found, ...await more]; return answered = true } catch { signal.throwIfAborted(); return false }
  }
  const up = await add(photon(q, spot, signal))
  // The second service: only nearby, unless the first gave nothing at all.
  if (!enough(found)) await add(nominatim(q, spot, found.length > 0, signal))
  const less = withoutKind(q)
  // One far place with exactly that name is what was meant, such as another city's landmark.
  if (loose && !enough(found) && spot && less && found.filter((p) => plain(p.title) === plain(q)).length !== 1) await add(up ? photon(less.rest, spot, signal, less.kind) : nominatim(less.rest, spot, true, signal))
  if (!answered) throw new Error("Place search didn't answer")

  const places = spot ? [...found.filter((p) => isNear(p, spot)), ...found.filter((p) => !isNear(p, spot))] : found
  const once = places.filter((p, i) => places.findIndex((o) => o.title === p.title && o.lat.toFixed(3) === p.lat.toFixed(3) && o.lng.toFixed(3) === p.lng.toFixed(3)) === i)
  seen.set(key, once)
  return once
}

// Where a stop that only has an address is, for the day map. Null when nothing fits. `rough`
// means only its street was found, not the house. A match far from the rest of the day is a
// different place with the same name, and one that shares no word with it is a wrong guess.
const FAR = 2 // degrees
const NUMBER = /\b\d{1,5}[a-z]?\b/i
const STREET = /^(?:the|and|street|road|lane|drive|avenue|avenida|boulevard|place|plaza|praca|square|calle|carrer|rua|passeig|paseo|largo|via|rue)$/
const wordsOf = (s: string) => plain(s).split(/[^\p{L}\d]+/u).filter((w) => w.length > 2 && !/^\d+$/.test(w) && !STREET.test(w))

export async function findStop(text: string, near: Spot | undefined, signal: AbortSignal): Promise<Spot & { rough: boolean } | null> {
  const parts = text.split(',').map((p) => p.trim())
  const lead = /^\d+[a-z]?$/i.test(parts[0]!) ? `${parts[0]} ${parts[1] ?? ''}` : parts[0]!
  const words = wordsOf(lead)
  const number = hasHouseNumber(lead) || /^\d{4,5}\s|\s\d{4,5}$/.test(lead) ? NUMBER.exec(lead)?.[0] : undefined
  const fits = (p: Place) => (!near || (Math.abs(p.lat - near.lat) <= FAR && Math.abs(p.lng - near.lng) <= FAR))
    && (!words.length || wordsOf(`${p.title} ${p.address}`).some((got) => words.some((w) => got.startsWith(w.slice(0, 4)))))
  const exact = (p: Place) => !number || new RegExp(`\\b${number}\\b`, 'i').test(`${p.title} ${p.address}`)
  const from = (list: Place[]) => list.find((p) => fits(p) && exact(p)) ?? list.find(fits)
  let found = from(await searchPlaces(text, near, signal, false))
  if (!found && number) found = from(await searchPlaces(text.replace(NUMBER, '').replace(/^[\s,]+/, '').replace(/\s+,/g, ','), near, signal, false))
  return found ? { lat: found.lat, lng: found.lng, rough: !exact(found) } : null
}

// Without a house number the address only names the area, so it keeps the place's name,
// whatever the event is called later.
export const withName = (p: Place): Place => (hasHouseNumber(p.address) ? p
  : { ...p, address: [p.title, p.address].filter(Boolean).join(', ').slice(0, 300) })
