// Turns a pasted link into something worth keeping: tracking removed, and the
// place's name and position read from the link itself where it holds them.
// Nothing is fetched. A short link hides its place, so the person names it instead.
export type PastedLink = {
  url: string
  from: 'google' | 'short' | 'airbnb' | 'viator' | 'other'
  title?: string
  address?: string
  lat?: number
  lng?: number
}

const TRACKING = /^(utm_\w+|gclid|gbraid|wbraid|fbclid|msclkid|igsh|igshid|mc_[ce]id|_ga|_gl|ref|ref_src)$/i
const AIRBNB_KEEP = ['check_in', 'check_out', 'adults', 'children', 'infants', 'pets']
const NUM = '(-?\\d{1,3}(?:\\.\\d+)?)'

const isGoogle = (host: string) => /^(www\.|maps\.)?google\.(com|[a-z]{2}|com?\.[a-z]{2})$/.test(host)
const isShort = (host: string, path: string) =>
  host === 'maps.app.goo.gl' || host === 'share.google' || (host === 'goo.gl' && path.startsWith('/maps'))
const isAirbnb = (host: string) => /^(www\.)?airbnb\.(com|[a-z]{2}|com?\.[a-z]{2})$/.test(host)

function decode(s: string) {
  const spaced = s.replace(/\+/g, ' ')
  try { return decodeURIComponent(spaced).trim() } catch { return spaced.trim() }
}

function position(lat: string | undefined, lng: string | undefined) {
  const p = { lat: Number(lat), lng: Number(lng) }
  return lat && lng && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 ? p : undefined
}

// A web address, whole or missing its https://. It can hold a private code, so it is never
// sent to place search.
export const looksLikeLink = (text: string) => /:\/\/|\bwww\.|[a-z0-9-]\.[a-z]{2,}(:\d+)?[/?#]\S/i.test(text)

export function parsePosition(text: string) {
  const m = new RegExp(`^\\s*${NUM}\\s*,\\s*${NUM}\\s*$`).exec(text)
  return m ? position(m[1], m[2]) : undefined
}

// "Name, street, city" as Google writes a stop in a directions link.
function named(text: string): Pick<PastedLink, 'title' | 'address' | 'lat' | 'lng'> {
  const at = parsePosition(text)
  if (at) return at
  const comma = text.indexOf(',')
  const title = (comma < 0 ? text : text.slice(0, comma)).trim()
  const address = comma < 0 ? '' : text.slice(comma + 1).trim()
  return { ...(title && { title }), ...(address && { address }) }
}

function google(url: URL): PastedLink {
  const params = url.searchParams
  const path = url.pathname
  const query = params.get('q') ?? params.get('query')
  if (path === '/search') return { url: `https://www.google.com/search?q=${encodeURIComponent(query ?? '')}`, from: 'google', ...(query && { title: query.trim() }) }

  // The data part marks the place itself. The @ part is only where the screen was
  // centred, which can be streets away, so it is never used as the position.
  const pins = [...path.matchAll(new RegExp(`!3d${NUM}!4d${NUM}`, 'g'))].at(-1)
  const ends = [...path.matchAll(new RegExp(`!1d${NUM}!2d${NUM}`, 'g'))].at(-1)
  const pin = position(pins?.[1], pins?.[2])
  const clean = `https://www.google.com${path}`

  const place = /^\/maps\/place\/([^/]+)/.exec(path)
  if (place) return { url: clean, from: 'google', ...named(decode(place[1]!)), ...pin }

  if (path.startsWith('/maps/dir/')) {
    const parts = path.slice('/maps/dir/'.length).split('/')
    const end = parts.findIndex((p) => p.startsWith('@') || p.startsWith('data='))
    const stops = (end < 0 ? parts : parts.slice(0, end)).filter(Boolean)
    // Directions through several places are a route, not one place.
    if (stops.length !== 1) return { url: params.has('api') ? url.href : clean, from: 'google' }
    return { url: clean, from: 'google', ...named(decode(stops[0]!)), ...(position(ends?.[2], ends?.[1]) ?? pin) }
  }
  if (query && path.startsWith('/maps')) {
    return { url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`, from: 'google', ...named(query) }
  }
  return { url: url.href, from: 'google', ...pin }
}

export function parseLink(text: string): PastedLink | null {
  const found = /https?:\/\/[^\s<>"]+/i.exec(text)?.[0]
  if (!found) return null
  let url: URL
  try { url = new URL(found) } catch { return null }
  if (url.username || url.password) return null
  const host = url.hostname

  if (isGoogle(host) && url.pathname === '/url') {
    const inner = url.searchParams.get('q') ?? url.searchParams.get('url')
    if (inner && !/^https?:\/\/[^/]*google\.[^/]*\/url/i.test(inner)) return parseLink(inner)
  }
  if (isGoogle(host)) return google(url)
  if (isShort(host, url.pathname)) return { url: `https://${host}${url.pathname}`, from: 'short' }
  if (isAirbnb(host)) {
    for (const key of [...url.searchParams.keys()]) if (!AIRBNB_KEEP.includes(key)) url.searchParams.delete(key)
    return { url: url.href, from: 'airbnb' }
  }
  if (/^(www\.)?viator\.com$/.test(host)) {
    const slug = /^\/(?:[a-z-]+\/)?tours\/[^/]+\/([^/]+)\//i.exec(url.pathname)?.[1]
    return { url: `https://www.viator.com${url.pathname}`, from: 'viator', ...(slug && { title: decode(slug).replace(/-/g, ' ') }) }
  }
  for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key)
  return { url: url.href, from: 'other' }
}
