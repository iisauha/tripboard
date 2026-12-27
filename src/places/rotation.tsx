import { useEffect, useState, useSyncExternalStore } from 'react'
import { today } from '../time'
import { coverCity, inOrder, type City } from './cities'
import { PlacePhoto } from './PlacePhoto'

const SHOW_FOR = 8000 // then a 2.5 second fade, set in places.css

const calm = window.matchMedia('(prefers-reduced-motion: reduce)')
const watch = (changed: () => void) => {
  calm.addEventListener('change', changed)
  document.addEventListener('visibilitychange', changed)
  return () => { calm.removeEventListener('change', changed); document.removeEventListener('visibilitychange', changed) }
}
const isPaused = () => calm.matches || document.hidden

async function load(url: string) {
  const image = new Image()
  image.src = url
  await image.decode()
}

export type Slides = { now?: City; before?: City; settled: () => void }

// Goes round the trip's destinations in order, starting where you are today. The next photo
// loads before it shows, and one that won't load is skipped. `wait` keeps several
// trips on one page from all changing at once.
export function useSlides(cities: City[], on: boolean, wait = 0): Slides {
  const [turn, setTurn] = useState<{ now: string; before?: string }>()
  const paused = useSyncExternalStore(watch, isPaused)
  const slides = inOrder(cities).filter((c) => c.photo_url)
  const now = slides.find((c) => c.id === turn?.now) ?? coverCity(cities, today())
  const before = slides.find((c) => c.id === turn?.before && c !== now)
  const list = JSON.stringify(slides.map((c) => [c.id, c.photo_url]))

  useEffect(() => {
    const all = JSON.parse(list) as [string, string][]
    if (!on || paused || all.length < 2) return
    let stopped = false
    const at = all.findIndex(([id]) => id === now?.id)
    const timer = window.setTimeout(async () => {
      for (let step = 1; step < all.length; step++) {
        const [id, url] = all[(at + step) % all.length]!
        const loaded = await load(url).then(() => true, () => false)
        if (stopped) return
        if (loaded) return setTurn({ now: id, before: now?.id })
      }
    }, SHOW_FOR + wait)
    return () => { stopped = true; window.clearTimeout(timer) }
  }, [on, paused, list, now?.id, wait])

  return { now, before, settled: () => setTurn((t) => t?.before ? { now: t.now } : t) }
}

// The photo leaving and the photo arriving on top of it.
export const SlideCover = ({ slides: { now, before, settled }, name }: { slides: Slides; name: string }) => (
  <div className="cover slides" onAnimationEnd={(e) => { if (e.target !== e.currentTarget) settled() }}>
    {before && <div key={before.id}><PlacePhoto city={before} name={name} /></div>}
    <div key={now?.id ?? 'none'} className={before && 'arriving'}><PlacePhoto city={now} name={name} /></div>
  </div>
)

// The same photos, blurred behind the page.
export const SlideBackdrop = ({ slides: { now, before } }: { slides: Slides }) => <>
  {before?.photo_url && <img key={before.id} src={before.photo_url} alt="" />}
  {now?.photo_url && <img key={now.id} className={before && 'arriving'} src={now.photo_url} alt="" />}
</>
