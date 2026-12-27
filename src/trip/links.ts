import type { Item } from '../supabase'

// Whole domains only, so "airbnb.example.com" is never shown as Airbnb.
const country = '(com|[a-z]{2}|com?\\.[a-z]{2})'
const site = (name: string, ending = country) => new RegExp(`(^|\\.)${name}\\.${ending}$`)
const google = site('google')
const known: [RegExp, string][] = [
  [site('viator', 'com'), 'Viator'], [site('airbnb'), 'Airbnb'], [site('booking', 'com'), 'Booking.com'],
  [site('getyourguide'), 'GetYourGuide'], [site('tripadvisor'), 'Tripadvisor'],
  [site('opentable'), 'OpenTable'], [site('thefork'), 'TheFork'], [/^maps\.app\.goo\.gl$/, 'Google Maps'],
]

export function linkName(url: string) {
  try {
    const { hostname, pathname } = new URL(url)
    if (google.test(hostname)) return pathname.startsWith('/maps') || hostname.startsWith('maps.') ? 'Google Maps' : 'Google'
    return known.find(([host]) => host.test(hostname))?.[1] ?? hostname.replace(/^www\./, '')
  } catch { return 'Link' }
}

export const linksOf = (i: Item) => [i.url, ...(i.links ?? [])].filter((u): u is string => Boolean(u && /^https?:\/\//i.test(u)))
export const withScheme = (url: string) => (/^https?:\/\//i.test(url) ? url : `https://${url}`)
export const mapsSearch = (place: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`
