import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { Icon } from '../Icon'
import { longDay, shortDay, weekdayOf } from '../time'

export type Pager = { go: (day: string, row?: string) => void; toTop: () => void }
const SEEN = 'tripboard:turned-page'
const seen = () => { try { return Boolean(localStorage.getItem(SEEN)) } catch { return true } }
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

// A drag has to go clearly sideways before the page follows, so reading up and down never moves it.
const SLACK = 10
const SIDEWAYS = 1.5
// The page turns once it is dragged this far, or flicked: at least FLICK px, still moving at SPEED px/ms.
const FAR = .3
const FLICK = 40
const SPEED = .35
const SLIDE = 300

type Drag = { x: number; y: number; grabbed: number; from: number; px: number; sideways: boolean; trail: { x: number; at: number }[] }

// One day per page, swiped like a book. The sideways movement is done here, not by the
// browser's scroll snapping, which could stop between two days on an iPhone. The page is always
// on one day, under a finger, or sliding to one day, and a swipe turns one page at most.
// Up and down the whole screen scrolls, since a scroller inside a scroller feels stuck on a
// phone. So that each day still keeps its own place, a neighboring page is held at the height
// it was left at, and the screen moves there once the page has turned.
export function DayPages({ days, day, onDay, ref, children }: {
  days: string[]; day: string; onDay: (day: string) => void; ref: Ref<Pager>; children: (day: string) => ReactNode
}) {
  const bar = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const pages = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const places = useRef(new Map<string, number>())
  const settled = useRef(day)
  const goal = useRef(day)
  const shifts = useRef(new Map<string, number>())
  const tall = useRef<number[]>([])
  const drag = useRef<Drag | null>(null)
  const touching = useRef(false)
  const timer = useRef(0)
  const wanted = useRef<string | undefined>(undefined)
  const [nudge, setNudge] = useState(() => days.length > 1 && !seen())
  const at = days.indexOf(day)

  const scroller = () => {
    const box = pages.current!.closest('.cards')
    return box && getComputedStyle(box).overflowY === 'auto' ? box : window
  }
  const scrollBy = (top: number) => { if (Math.abs(top) >= 1) scroller().scrollBy({ top, behavior: 'instant' }) }
  // Where the strip rests once the screen has scrolled. Worked out, not read off the strip,
  // because a card that just got shorter pushes the strip up.
  const rest = () => {
    const box = scroller()
    return (box instanceof Element ? box.getBoundingClientRect().top : 0) + parseFloat(getComputedStyle(bar.current!).top)
  }
  // How far the strip still is from there.
  const lift = () => bar.current!.getBoundingClientRect().top - rest()
  // How far the current day has scrolled under the strip. 0 while its top still shows.
  const depth = () => Math.max(0, rest() + bar.current!.offsetHeight - pages.current!.getBoundingClientRect().top)
  const stuck = () => lift() < 1

  // Puts the pages at a day, moved px to the side. The card fits the day, and grows or
  // shrinks along with the finger between two.
  function place(px: number, ms = 0) {
    const [box, row] = [pages.current, track.current]
    if (!box || !row) return // closed while a size change was on its way
    const n = days.indexOf(goal.current)
    const x = Math.min(Math.max(0, n - px / (box.clientWidth || 1)), days.length - 1)
    const [a, b] = [tall.current[Math.floor(x)] ?? 0, tall.current[Math.ceil(x)] ?? 0]
    row.style.transition = ms ? `transform ${ms}ms var(--ease)` : 'none'
    box.style.transition = ms ? `height ${ms}ms var(--ease)` : 'none'
    row.style.transform = `translateX(calc(${-100 * n}% + ${px}px))`
    box.style.height = `${a + (b - a) * (x % 1)}px`
  }

  function measure() {
    const box = pages.current
    if (!box?.clientWidth) return
    const held = stuck()
    tall.current = [...track.current!.children as HTMLCollectionOf<HTMLElement>].map((page) => {
      const shift = shifts.current.get(page.dataset.day!) ?? 0
      page.style.translate = shift ? `0 ${shift}px` : ''
      return Math.max(0, shift + page.offsetHeight)
    })
    // Room below the cards, not in them, so a short day can't pull the strip down.
    const panel = box.closest<HTMLElement>('.tabpanel')
    if (panel) panel.style.minHeight = held ? `${window.innerHeight - panel.getBoundingClientRect().top}px` : ''
  }

  // Content changed size: a map opened, or something was added.
  function resized() {
    measure()
    if (drag.current?.sideways) place(drag.current.px)
    else if (timer.current) pages.current!.style.height = `${tall.current[days.indexOf(goal.current)] ?? 0}px`
    else place(0)
  }

  // Lines the other days up at the height they were left at.
  function prepare() {
    const deep = depth()
    const held = stuck()
    if (held) places.current.set(settled.current, deep)
    shifts.current = new Map(held ? days.filter((d) => d !== settled.current).map((d) => [d, deep - (places.current.get(d) ?? 0)]) : [])
    measure()
  }

  // The day has arrived. The screen takes over its height, so nothing moves to the eye.
  function finish() {
    window.clearTimeout(timer.current)
    timer.current = 0
    const box = pages.current
    if (!box?.clientWidth) return
    const shift = shifts.current.get(goal.current) ?? 0
    const top = box.getBoundingClientRect().top + shift
    shifts.current = new Map()
    settled.current = goal.current
    measure()
    place(0)
    if (shift) scrollBy(box.getBoundingClientRect().top - top)
    measure()
  }

  function arrive() {
    // Not under a finger that is scrolling: moving the screen then makes it jump.
    if (touching.current) timer.current = window.setTimeout(() => latest.current.arrive(), 100)
    else finish()
  }

  // Slides to a day from px beside where the current one rests.
  function slide(to: string, px: number) {
    const from = days.indexOf(goal.current)
    const n = days.indexOf(to)
    goal.current = to
    place(px + (n - from) * pages.current!.clientWidth)
    track.current!.getBoundingClientRect() // the slide starts from here
    const ms = calm() ? 0 : SLIDE
    place(0, ms)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => latest.current.arrive(), ms + 20)
    if (to === day) return
    try { localStorage.setItem(SEEN, '1') } catch { /* private browsing: the hint shows again */ }
    onDay(to)
  }

  const reveal = (row: string) => pages.current!.querySelector(`[data-moment=${row}]`)?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
  // Jumps wait for the day to be on the page, then open it without sliding past the ones between.
  useLayoutEffect(() => {
    if (day !== goal.current) {
      finish()
      prepare()
      goal.current = day
      finish()
    } else resized()
    if (wanted.current) reveal(wanted.current)
    wanted.current = undefined
  }, [day, days.join()])

  function go(to: string, row?: string) {
    const n = days.indexOf(to)
    if (n < 0) return
    if (nudge) setNudge(false)
    if (to === day) return row ? reveal(row) : scrollBy(-depth())
    if (!row && Math.abs(n - at) === 1) {
      const px = grab()
      return slide(to, px)
    }
    wanted.current = row
    onDay(to)
  }
  // Under the cover photo the strip can sit low on the screen, with its day out of sight.
  function pick(to: string) {
    if (bar.current!.getBoundingClientRect().top > window.innerHeight / 2) scrollBy(lift())
    if (to !== day || depth()) go(to)
  }
  useImperativeHandle(ref, () => ({ go, toTop: () => scrollBy(-depth()) }))

  // Takes hold of the pages where they are, also halfway through a slide.
  function grab() {
    const px = new DOMMatrix(getComputedStyle(track.current!).transform).m41 + days.indexOf(goal.current) * pages.current!.clientWidth
    finish()
    prepare()
    place(px)
    return px
  }

  function down(e: TouchEvent) {
    touching.current = true
    if (nudge) setNudge(false)
    const was = drag.current
    drag.current = null
    if (was?.sideways) slide(goal.current, was.px) // a second finger lets go of the page
    const at = e.target as Element
    // Days turn on their card and on the empty space under it, but not on a map or a sheet.
    if (e.touches.length !== 1 || !pages.current?.offsetParent || at.closest('dialog, .daymap, input, select, textarea') || (at.closest('.card') && !pages.current.contains(at))) return
    const { clientX: x, clientY: y } = e.touches[0]!
    drag.current = { x, y, grabbed: x, from: 0, px: 0, sideways: false, trail: [{ x, at: e.timeStamp }] }
  }

  function move(e: TouchEvent) {
    const d = drag.current
    if (!d) return
    const { clientX, clientY } = e.touches[0]!
    if (!d.sideways) {
      const [x, y] = [Math.abs(clientX - d.x), Math.abs(clientY - d.y)]
      if (Math.max(x, y) < SLACK) return
      // Decided once: a scroll stays a scroll until the finger lifts.
      if (x < SIDEWAYS * y || !e.cancelable) { drag.current = null; return }
      d.sideways = true
      d.grabbed = clientX
      d.from = grab()
    }
    if (e.cancelable) e.preventDefault()
    const wide = pages.current!.clientWidth
    const n = days.indexOf(goal.current)
    const px = Math.min(wide, Math.max(-wide, d.from + clientX - d.grabbed))
    // Before the first day and after the last there is nothing, so the page only gives a little.
    d.px = (px > 0 && n === 0) || (px < 0 && n === days.length - 1) ? px / 4 : px
    d.trail = [...d.trail.filter((t) => e.timeStamp - t.at < 100), { x: clientX, at: e.timeStamp }]
    place(d.px)
  }

  function up(e: TouchEvent) {
    touching.current = e.touches.length > 0
    const d = drag.current
    drag.current = null
    if (!d?.sideways) return
    const last = d.trail.at(-1)!
    const by = last.x - d.x
    // A finger that rests before it lifts is not a flick.
    const speed = (last.x - d.trail[0]!.x) / Math.max(1, e.timeStamp - d.trail[0]!.at)
    const way = Math.sign(by)
    const flicked = Math.abs(by) >= FLICK && speed * way >= SPEED
    const dragged = Math.abs(by) >= FAR * pages.current!.clientWidth && speed * way > -SPEED
    const next = e.type === 'touchend' && (flicked || dragged) ? days[days.indexOf(goal.current) - way] : undefined
    slide(next ?? goal.current, d.px)
  }

  const latest = useRef({ arrive, resized, down, move, up })
  useLayoutEffect(() => { latest.current = { arrive, resized, down, move, up } })
  useEffect(() => () => window.clearTimeout(timer.current), [])

  useEffect(() => {
    const area = pages.current!.closest<HTMLElement>('.cards') ?? pages.current!
    const start = (e: TouchEvent) => latest.current.down(e)
    const drags = (e: TouchEvent) => latest.current.move(e)
    const end = (e: TouchEvent) => latest.current.up(e)
    area.addEventListener('touchstart', start, { passive: true })
    area.addEventListener('touchmove', drags, { passive: false })
    area.addEventListener('touchend', end)
    area.addEventListener('touchcancel', end)
    return () => {
      area.removeEventListener('touchstart', start)
      area.removeEventListener('touchmove', drags)
      area.removeEventListener('touchend', end)
      area.removeEventListener('touchcancel', end)
    }
  }, [])

  // Two fingers sideways on a laptop's trackpad turn one page, until they stop.
  const turnBy = useRef<(step: number) => void>(() => {})
  useEffect(() => { turnBy.current = (step) => { if (days[at + step]) go(days[at + step]!) } })
  useEffect(() => {
    const box = pages.current!
    let [sum, turned, quiet] = [0, false, 0]
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) || (e.target as Element).closest('dialog, .daymap')) return
      e.preventDefault()
      window.clearTimeout(quiet)
      quiet = window.setTimeout(() => { sum = 0; turned = false }, 150)
      sum += e.deltaX
      if (turned || Math.abs(sum) < 60) return
      turned = true
      turnBy.current(Math.sign(sum))
    }
    box.addEventListener('wheel', wheel, { passive: false })
    return () => { window.clearTimeout(quiet); box.removeEventListener('wheel', wheel) }
  }, [])

  useEffect(() => {
    const watch = new ResizeObserver(() => latest.current.resized())
    for (const page of track.current!.children) watch.observe(page)
    return () => watch.disconnect()
  }, [days.join()])

  // Keep the chosen day in sight without moving the page itself.
  useEffect(() => {
    const chosen = strip.current?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (chosen && strip.current) strip.current.scrollLeft = chosen.offsetLeft - (strip.current.clientWidth - chosen.offsetWidth) / 2
  }, [day])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
      const next = days[at + step]
      if (!step || !next || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !pages.current?.offsetParent) return
      if (document.querySelector('dialog[open]') || (e.target as Element).closest?.('input, select, textarea, .daymap')) return
      e.preventDefault()
      go(next)
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  })

  // As many dots as fit. On a long trip they slide along, smaller where more days follow.
  const most = 9
  const first = Math.max(0, Math.min(at - (most - 1) / 2, days.length - most))
  const dots = days.slice(first, first + most).map((d, n, all) => {
    const more = (n === 0 && first > 0) || (n === all.length - 1 && first + most < days.length)
    return <i key={d} className={d === day ? 'on' : more ? 'more' : undefined} />
  })
  const turn = (to: string | undefined, side: 'before' | 'after') => to
    ? <button className={side} aria-label={`${side === 'before' ? 'Previous' : 'Next'} day, ${longDay(to)}`} onClick={() => go(to)}><Icon name="right" /><span>{weekdayOf(to)}, {shortDay(to)}</span></button> : <span />
  const arrow = (to: string | undefined, side: 'before' | 'after') =>
    <button className={`round small arrow ${side}`} aria-label={side === 'before' ? 'Previous day' : 'Next day'} disabled={!to} onClick={() => go(to!)}><Icon name="right" /></button>
  return <>
    <div className="daybar" ref={bar}>
      {arrow(days[at - 1], 'before')}
      <div className="days" role="group" aria-label="Day" ref={strip}>
        {days.map((d) => <button key={d} aria-pressed={d === day} aria-label={longDay(d)} onClick={() => pick(d)}>
          {weekdayOf(d)}<b>{Number(d.slice(8))}</b></button>)}
      </div>
      {arrow(days[at + 1], 'after')}
      {days.length > 1 && <div className="dots" aria-hidden="true">{dots}</div>}
    </div>
    <div className={nudge ? 'pages nudge' : 'pages'} ref={pages}>
      <div className="track" ref={track}>
      {days.map((d, n) => <section key={d} className="page" data-day={d} inert={d !== day}>
        {/* Only the days beside this one, so a long trip stays light. */}
        {Math.abs(n - at) <= 1 && <>{children(d)}<nav className="turn" aria-label="Other days">{turn(days[n - 1], 'before')}{turn(days[n + 1], 'after')}</nav></>}
      </section>)}
      </div>
    </div>
  </>
}
