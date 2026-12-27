import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { Icon } from '../Icon'
import { longDay, shortDay, weekdayOf } from '../time'

export type Pager = { go: (day: string, row?: string) => void; toTop: () => void }
const SEEN = 'tripboard:turned-page'
const seen = () => { try { return Boolean(localStorage.getItem(SEEN)) } catch { return true } }
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

// One day per page, swiped like a book. Only the pages move sideways. Up and down the whole
// screen scrolls, since a scroller inside a scroller feels stuck on a phone. So that each day
// still keeps its own place, a neighboring page is held at the height it was left at, and
// the screen moves there once the page has turned.
export function DayPages({ days, day, onDay, ref, children }: {
  days: string[]; day: string; onDay: (day: string) => void; ref: Ref<Pager>; children: (day: string) => ReactNode
}) {
  const bar = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const pages = useRef<HTMLDivElement>(null)
  const places = useRef(new Map<string, number>())
  const settled = useRef(day)
  const width = useRef(0)
  const wanted = useRef<{ day: string; row?: string } | null>(null)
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

  function layout() {
    const box = pages.current
    if (!box?.clientWidth) return
    const held = stuck()
    const deep = depth()
    const x = box.scrollLeft / box.clientWidth
    const tall: number[] = []
    for (const page of box.children as HTMLCollectionOf<HTMLElement>) {
      const d = page.dataset.day!
      const shift = d === settled.current || !held ? 0 : deep - (places.current.get(d) ?? 0)
      page.style.translate = shift ? `0 ${shift}px` : ''
      tall.push(Math.max(0, shift + page.offsetHeight))
    }
    // The card fits the day, and grows or shrinks along with the finger between two.
    const n = Math.min(Math.max(0, Math.floor(x)), tall.length - 1)
    const next = tall[n + 1] ?? tall[n]!
    box.style.height = `${tall[n]! + (next - tall[n]!) * Math.max(0, x - n)}px`
    // Room below the cards, not in them, so a short day can't pull the strip down.
    const panel = box.closest<HTMLElement>('.tabpanel')
    if (panel) panel.style.minHeight = held ? `${window.innerHeight - panel.getBoundingClientRect().top}px` : ''
  }

  // The page has come to rest on a day.
  function settle() {
    const box = pages.current
    if (!box?.clientWidth) return
    const x = box.scrollLeft / box.clientWidth
    const next = days[Math.round(x)]
    if (!next || Math.abs(x - Math.round(x)) > .02) return
    if (next !== settled.current) {
      const held = stuck()
      if (held) places.current.set(settled.current, depth())
      settled.current = next
      layout()
      // Measured again, since a shorter day may have moved the screen by itself.
      if (held) scrollBy((places.current.get(next) ?? 0) - depth())
      if (nudge) setNudge(false)
      try { localStorage.setItem(SEEN, '1') } catch { /* private browsing: the hint shows again */ }
    }
    layout()
  }
  const latest = useRef({ settle, layout })
  useLayoutEffect(() => { latest.current = { settle, layout } })

  const reveal = (row: string) => pages.current!.querySelector(`[data-moment=${row}]`)?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
  // Jumps wait for the day to be on the page, then open it without sliding past the ones between.
  useLayoutEffect(() => {
    const box = pages.current!
    const to = wanted.current
    wanted.current = null
    if (!to && days.indexOf(settled.current) >= 0) return latest.current.layout()
    box.scrollLeft = at * box.clientWidth
    if (!to) settled.current = day
    latest.current.settle()
    if (to?.row) reveal(to.row)
  }, [day, days.join()])

  function go(to: string, row?: string) {
    const n = days.indexOf(to)
    if (n < 0) return
    if (to === day) return row ? reveal(row) : scrollBy(-depth())
    if (!row && Math.abs(n - at) === 1 && !calm()) return pages.current!.scrollTo({ left: n * pages.current!.clientWidth, behavior: 'smooth' })
    wanted.current = { day: to, row }
    onDay(to)
  }
  // Under the cover photo the strip can sit low on the screen, with its day out of sight.
  function pick(to: string) {
    if (bar.current!.getBoundingClientRect().top > window.innerHeight / 2) scrollBy(lift())
    if (to !== day || depth()) go(to)
  }
  useImperativeHandle(ref, () => ({ go, toTop: () => scrollBy(-depth()) }))

  // The strip follows the finger. The rest waits until the page stops.
  const timer = useRef(0)
  function scrolled() {
    const box = pages.current!
    if (!box.clientWidth) return
    const near = days[Math.round(box.scrollLeft / box.clientWidth)]
    if (near && near !== day) onDay(near)
    layout()
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => latest.current.settle(), 120)
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])

  // Days grow when a map opens or something is added. Turning the phone, or coming back to
  // this tab, loses the sideways place.
  useEffect(() => {
    const box = pages.current!
    const watch = new ResizeObserver(() => {
      if (box.clientWidth !== width.current) {
        width.current = box.clientWidth
        box.scrollLeft = Math.max(0, days.indexOf(settled.current)) * box.clientWidth
      }
      latest.current.layout()
    })
    watch.observe(box)
    for (const page of box.children) watch.observe(page)
    return () => watch.disconnect()
  }, [day, days.join()])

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

  // A short day leaves space under its card, right where a thumb swipes, so that turns pages too.
  const turnBy = useRef<(step: number) => void>(() => {})
  useEffect(() => { turnBy.current = (step) => { if (days[at + step]) go(days[at + step]!) } })
  useEffect(() => {
    const area = pages.current!.closest('.cards')
    let from: Touch | null = null
    const down = (e: Event) => {
      const { touches, target } = e as TouchEvent
      from = touches.length === 1 && pages.current?.offsetParent && !(target as Element).closest('.card, dialog') ? touches[0]! : null
    }
    const up = (e: Event) => {
      const to = (e as TouchEvent).changedTouches[0]
      if (!from || !to) return
      const [x, y] = [to.clientX - from.clientX, to.clientY - from.clientY]
      from = null
      if (Math.abs(x) > 50 && Math.abs(x) > 2 * Math.abs(y)) turnBy.current(x < 0 ? 1 : -1)
    }
    area?.addEventListener('touchstart', down, { passive: true })
    area?.addEventListener('touchend', up, { passive: true })
    return () => { area?.removeEventListener('touchstart', down); area?.removeEventListener('touchend', up) }
  }, [])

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
    <div className={nudge ? 'pages nudge' : 'pages'} ref={pages} onScroll={(e) => { if (e.target === e.currentTarget) scrolled() }}>
      {days.map((d, n) => <section key={d} className="page" data-day={d} inert={d !== day}>
        {/* Only the days beside this one, so a long trip stays light. */}
        {Math.abs(n - at) <= 1 && <>{children(d)}<nav className="turn" aria-label="Other days">{turn(days[n - 1], 'before')}{turn(days[n + 1], 'after')}</nav></>}
      </section>)}
    </div>
  </>
}
