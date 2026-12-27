import type { Item } from '../supabase'

const known: [RegExp, string][] = [
  [/(^|\.)viator\.com$/, 'Viator'], [/(^|\.)airbnb\.[a-z.]+$/, 'Airbnb'], [/(^|\.)booking\.com$/, 'Booking.com'],
  [/(^|\.)getyourguide\.[a-z.]+$/, 'GetYourGuide'], [/(^|\.)tripadvisor\.[a-z.]+$/, 'Tripadvisor'],
  [/(^|\.)opentable\.[a-z.]+$/, 'OpenTable'], [/(^|\.)thefork\.[a-z.]+$/, 'TheFork'],
  [/^maps\.app\.goo\.gl$|^maps\.google\./, 'Google Maps'],
]

export function linkName(url: string) {
  try {
    const { hostname, pathname } = new URL(url)
    if (/(^|\.)google\./.test(hostname)) return pathname.startsWith('/maps') ? 'Google Maps' : 'Google'
    return known.find(([host]) => host.test(hostname))?.[1] ?? hostname.replace(/^www\./, '')
  } catch { return 'Link' }
}

export const linksOf = (i: Item) => [i.url, ...(i.links ?? [])].filter((u): u is string => Boolean(u && /^https?:\/\//i.test(u)))
export const withScheme = (url: string) => (/^https?:\/\//i.test(url) ? url : `https://${url}`)
export const mapsSearch = (place: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`
