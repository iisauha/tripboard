// Photos of places from Wikimedia Commons: free, no key. Only the search text is sent.
// Reuse rules: every photo keeps its credit and a link to its page, which states the licence.
// https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia
export type Photo = { url: string; page: string; credit: string }
type Ranked = Photo & { rank: number }

type Meta = Record<string, { value?: unknown } | undefined>
type Info = { thumburl?: string; descriptionurl?: string; width?: number; height?: number; mime?: string; extmetadata?: Meta }
export type FilePage = { title?: string; index?: number; imageinfo?: Info[] }

// Commons only serves a few widths. 1280 suits a cover and 500 suits a small card.
export const small = (url: string) => url.replace(/\/1280px-/, '/500px-')

const plain = (html: string) => new DOMParser().parseFromString(html, 'text/html').body.textContent ?? ''
const FREE = /^(cc0|public domain|pd\b|cc[ -]by(-sa)?[ -]\d)/i

// Skips anything small, upright, very wide, or without a licence and credit we can show.
export function toPhoto(page: FilePage, toText = plain): Photo | null {
  const i = page.imageinfo?.[0]
  if (!i?.thumburl || !i.descriptionurl || !i.width || !i.height) return null
  const shape = i.width / i.height
  if (i.mime !== 'image/jpeg' || i.width < 1600 || shape < 1.2 || shape > 2.6) return null
  const text = (k: string) => toText(String(i.extmetadata?.[k]?.value ?? '')).replace(/\s+/g, ' ').trim()
  const licence = text('LicenseShortName')
  const by = text('Attribution') || text('Artist')
  const free = /^(cc0|public domain|pd\b)/i.test(licence)
  if (!FREE.test(licence) || text('Restrictions').includes('personality') || (!by && !free) || by.length > 200) return null
  const url = i.thumburl.split('?')[0]!
  if (!/^https:\/\/(thumb|upload)\.wikimedia\.org\/wikipedia\/commons\/thumb\/[^\s"'<>\\]+\/1280px-/.test(url)) return null
  if (!i.descriptionurl.startsWith('https://commons.wikimedia.org/wiki/')) return null
  return { url, page: i.descriptionurl.replace(/["'<>\\]/g, encodeURIComponent), credit: [by, licence].filter(Boolean).join(', ') }
}

// Prize-winning photos tagged with a place are often of its birds and beetles, so
// photos filed under sights and views move up, and wildlife, people and events move down.
const SIGHTS = /exterior|cityscape|skyline|panoram|aerial|views? (of|from)|landscape|old town|historic|castle|palace|cathedral|basilica|church|monaster|temple|mosque|architecture|buildings?|towers?|bridge|square|street|monument|lighthouse|coast|beach|cliff|mountain|lake|river|garden|\bparks?\b|sunset|sunrise|night|blue hour/gi
const OTHER = /fauna|flora|animal|species|birds?\b|insect|beetle|butterfl|spider|fish|mammal|horse|plants? |flowers?|fung|underwater|portrait|people|musician|concert|perform|festival|tennis|football|\bsports?\b|race|aircraft|airplane|locomotive|\btrains?\b|\bcars\b|food|dish|relief|painting|manuscript|interiors?\b|ceiling|\([A-Z][a-z]+ [a-z]{4,}\)/gi
const count = (text: string, words: RegExp) => new Set((text.match(words) ?? []).map((w) => w.toLowerCase())).size

export function score(page: FilePage) {
  // Some categories are about the photographer or the camera, not the picture.
  const about = String(page.imageinfo?.[0]?.extmetadata?.Categories?.value ?? '').split('|')
    .filter((c) => !/user:|missing SDC|^taken with/i.test(c)).join('|')
  const text = `${page.title ?? ''}|${about}`
  return Math.min(count(text, SIGHTS), 4) - 3 * count(text, OTHER)
}

async function ask(from: Record<string, string>, signal?: AbortSignal): Promise<FilePage[]> {
  const q = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', origin: '*', ...from,
    prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '1280',
    iiextmetadatafilter: 'Artist|Attribution|LicenseShortName|Restrictions|Categories',
  })
  const limit = AbortSignal.timeout(8000)
  const res = await fetch(`https://commons.wikimedia.org/w/api.php?${q}`, {
    credentials: 'omit', signal: signal ? AbortSignal.any([signal, limit]) : limit,
  })
  if (!res.ok) throw new Error(`Photo search failed: ${res.status}`)
  const body = await res.json() as { error?: unknown; query?: { pages?: FilePage[] } }
  if (body.error) throw new Error('Photo search is busy') // answered with a 200
  return (body.query?.pages ?? []).sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
}
const search = (text: string) => ({ generator: 'search', gsrnamespace: '6', gsrlimit: '50', gsrsearch: `${text} filetype:bitmap filew:>1599` })
const category = (name: string) => ({ generator: 'categorymembers', gcmtitle: `Category:${name}`, gcmtype: 'file', gcmlimit: '50', gcmsort: 'timestamp', gcmdir: 'desc' })

const seen = new Map<string, Ranked[]>()

// Pictures that Commons reviewers picked out as good come first. The categories cover
// for the search, which is sometimes too busy to answer.
export async function findPhotos(place: string, signal?: AbortSignal): Promise<Ranked[]> {
  const words = place.replace(/[":|#<>(){}[\]~*?\\]/g, ' ').replace(/\s+/g, ' ').trim()
  const known = seen.get(words)
  if (known || !words) return known ?? []
  const found = new Map<string, Ranked>()
  let answered = 0
  let tries = 0
  for (const from of [search(`${words} incategory:"Featured pictures on Wikimedia Commons|Quality images"`),
    category(`Featured pictures of ${words}`), category(`Quality images of ${words}`), search(words)]) {
    tries++
    try {
      for (const page of await ask(from, signal)) {
        const photo = toPhoto(page)
        if (photo && !found.has(photo.url)) found.set(photo.url, { ...photo, rank: score(page) })
      }
      answered++
    } catch { signal?.throwIfAborted() }
    if ([...found.values()].filter((f) => f.rank > 0).length >= 8) break
  }
  if (!found.size && answered < tries) throw new Error('Photo search is busy')
  const all = [...found.values()].sort((a, b) => b.rank - a.rank)
  const sights = all.filter((p) => p.rank > -3)
  const photos = (sights.length ? sights : all).slice(0, 12)
  if (photos.length) seen.set(words, photos)
  return photos
}

// The photo to start with. Better none than one that is probably not of the place.
export const firstPhoto = (place: string): Promise<Photo | null> =>
  findPhotos(place).then(([p]) => p && p.rank > -2 ? p : null, () => null)

export const photoColumns = (p: Photo | null | undefined) =>
  ({ photo_url: p?.url ?? null, photo_page: p?.page ?? null, photo_credit: p?.credit ?? null })
