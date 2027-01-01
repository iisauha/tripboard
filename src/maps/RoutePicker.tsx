import { useRef, useState, type PointerEvent } from 'react'
import { nameOfStop, type DayRoute, type Ends } from './dayRoute.ts'

const ROW = 3.25 // rem, as in maps.css
type End = 'start' | 'end'

// The day's stops on one line, with the route between A and B in blue. Like picking two dates:
// tap Start or End, then a stop. A and B can also be dragged along the line.
export function RoutePicker({ route, onPick }: { route: DayRoute; onPick: (ends: Ends) => void }) {
  const { all } = route
  const list = useRef<HTMLOListElement>(null)
  const [end, setEnd] = useState<End>('start')
  // Where A and B are while one is being dragged.
  const [drag, setDrag] = useState<{ end: End; from: number; to: number }>()
  const { from, to } = drag ?? route
  const last = all.length - 1

  // The day's own first and last stop stay open ended, so what is added before or after joins in.
  const pick = (a: number, b: number) => onPick({ start: a > 0 ? all[a]!.keys[0]! : null, end: b < last ? all[b]!.keys.at(-1)! : null })
  // Past the other end, the route runs on to the day's own start or end.
  function tap(n: number) {
    if (end === 'start' ? n === last : n === 0) return
    if (end === 'start') pick(n, n < to ? to : last)
    else pick(n > from ? from : 0, n)
    setEnd(end === 'start' ? 'end' : 'start')
  }

  function at(y: number) {
    const rows = [...list.current!.children].map((r) => r.getBoundingClientRect())
    const n = rows.findIndex((r) => y < r.bottom)
    return n < 0 ? last : n
  }
  // Both stay the same element while they move, so a finger never loses them and they can glide.
  const handle = (which: End, letter: string, n: number) => <i className="routeend grab" aria-hidden="true" style={{ top: `${n * ROW}rem` }} {...{
    onPointerDown: (e: PointerEvent<HTMLElement>) => { e.currentTarget.setPointerCapture(e.pointerId); setEnd(which); setDrag({ end: which, from, to }) },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (!drag) return
      const n = at(e.clientY)
      setDrag(which === 'start' ? { ...drag, from: Math.min(n, to - 1) } : { ...drag, to: Math.max(n, from + 1) })
    },
    onPointerUp: () => { if (drag && (drag.from !== route.from || drag.to !== route.to)) pick(drag.from, drag.to); setDrag(undefined) },
    onPointerCancel: () => setDrag(undefined),
  }}>{letter}</i>

  const card = (which: End, letter: string, n: number) => (
    <button type="button" aria-pressed={end === which} onClick={() => setEnd(which)}>
      <i className="routeend" aria-hidden="true">{letter}</i><span><small>{which === 'start' ? 'Start' : 'End'}</small><b>{nameOfStop(all[n]!)}</b></span>
    </button>
  )
  return <div className="routepicker">
    <div className="routeends" role="group" aria-label="Which end to change">{card('start', 'A', from)}{card('end', 'B', to)}</div>
    <div className={drag ? 'routeline dragging' : 'routeline'}>
    <i className="wire" /><i className="wire on" style={{ top: `${(from + .5) * ROW}rem`, height: `${(to - from) * ROW}rem` }} />
    <ol ref={list} aria-label={end === 'start' ? 'Pick the start' : 'Pick the end'}>
      {all.map((s, n) => {
        const on = n >= from && n <= to
        const which = n === from ? 'start' : n === to ? 'end' : undefined
        const name = nameOfStop(s)
        return <li key={s.keys[0]} className={on ? 'on' : undefined}>
          <i className="dot" />
          <button type="button" disabled={end === 'start' ? n === last : n === 0} onClick={() => tap(n)}>
            <span className="name"><span>{name}</span>{s.address && !s.airport && <small>{s.address}</small>}</span>
            <span className="hidden">{which === 'start' ? ', start' : which === 'end' ? ', end' : on ? ', on the route' : ', left out'}</span></button>
        </li>
      })}
    </ol>
    {handle('start', 'A', from)}{handle('end', 'B', to)}
    </div>
  </div>
}
