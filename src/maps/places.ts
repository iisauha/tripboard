// Place search on free OpenStreetMap services with no key: Photon first, then Nominatim
// when it doesn't answer. Both public servers are for occasional use, so nothing is sent on
// typing, only when someone asks for a search. Photon allows "very occasional searches",
// Nominatim forbids suggestions and needs the referrer.
// https://github.com/komoot/photon
// https://operations.osmfoundation.org/policies/nominatim/
import { looksLikeLink } from './links.ts'
import { hasHouseNumber } from './routes.ts'

export type Place = { title: string; address: string; lat: number; lng: number }
type Feature = { geometry?: { coordinates?: unknown }; properties?: Record<string, unknown> }

type Near = { lat: number; lng: number } | undefined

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

// Both services ask for at most one question a second, whichever screen is asking.
const GAP = 1100
let free = 0
async function turn(signal: AbortSignal) {
  const wait = free - Date.now()
  free = Math.max(free, Date.now()) + GAP
  if (wait > 0) await new Promise((done) => setTimeout(done, wait))
  signal.throwIfAborted()
}

export async function searchPlaces(text: string, near: Near, signal: AbortSignal) {
  const q = text.trim()
  // Checked here too, so no screen can send one, such as the day map with a saved address.
  if (looksLikeLink(q)) return []
  // A rough area is enough to rank nearby places first.
  const lat = near && Math.round(near.lat * 10) / 10
  const lng = near && Math.round(near.lng * 10) / 10
  const key = `${q}|${lat}|${lng}`
  const known = seen.get(key)
  if (known) return known
  await turn(signal)

  const photon = new URLSearchParams({ q, limit: '6', lang: 'en' })
  const nominatim = new URLSearchParams({ q, limit: '6', format: 'jsonv2', 'accept-language': 'en' })
  if (lat !== undefined && lng !== undefined) {
    photon.set('lat', String(lat))
    photon.set('lon', String(lng))
    nominatim.set('viewbox', [lng - 0.3, lat + 0.3, lng + 0.3, lat - 0.3].map((n) => n.toFixed(1)).join(','))
  }
  let places: (Place | null)[]
  try {
    const body = await get(`https://photon.komoot.io/api/?${photon}`, signal) as { features?: Feature[] }
    places = (body.features ?? []).map(fromPhoton)
  } catch {
    signal.throwIfAborted()
    places = (await get(`https://nominatim.openstreetmap.org/search?${nominatim}`, signal) as Found[]).map(fromNominatim)
  }
  const found = places.filter((x) => x !== null)
  seen.set(key, found)
  return found
}

// Where a stop that only has an address is, for the day map. Null when nothing fits.
// A match far from the rest of the day is a different place with the same name.
const FAR = 2 // degrees
export async function findStop(text: string, near: Near, signal: AbortSignal) {
  const [found] = await searchPlaces(text, near, signal)
  if (!found || (near && (Math.abs(found.lat - near.lat) > FAR || Math.abs(found.lng - near.lng) > FAR))) return null
  return { lat: found.lat, lng: found.lng }
}

// Without a house number the address only names the area, so it keeps the place's name,
// whatever the event is called later.
export const withName = (p: Place): Place => (hasHouseNumber(p.address) ? p
  : { ...p, address: [p.title, p.address].filter(Boolean).join(', ').slice(0, 300) })
