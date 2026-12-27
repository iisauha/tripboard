import { useEffect, useRef, useState } from 'react'
import { Badge } from '../Icon'
import { longDay, weekdayOf } from '../time'
import { sortDay } from './order'
import { Timeline } from './Timeline'
import type { TripView } from './view'

function Day({ day, view }: { day: string; view: TripView }) {
  const items = sortDay(view.items.filter((i) => i.day === day))
  const planA = items.filter((i) => i.plan === 'A')
  const planB = items.filter((i) => i.plan === 'B')
  return (
    <>
      {planA.length > 0 && <Timeline items={planA} view={view} />}
      {items.length === 0 && <p className="empty">Nothing planned yet.</p>}
      {planB.length > 0 && <><h3>Plan B, if you're tired or it rains</h3><Timeline items={planB} view={view} /></>}
    </>
  )
}

export function DayCard({ view }: { view: TripView }) {
  const { days, day, canEdit } = view
  const [all, setAll] = useState(false)
  const strip = useRef<HTMLDivElement>(null)

  // Keep the chosen day in sight without moving the page itself.
  useEffect(() => {
    const chosen = strip.current?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (chosen && strip.current) strip.current.scrollLeft = chosen.offsetLeft - (strip.current.clientWidth - chosen.offsetWidth) / 2
  }, [day, all])

  const add = (d: string) => { view.pickDay(d); view.open({ sheet: 'item', kind: 'activity' }) }
  return (
    <section className="card itinerary">
      <header><Badge name="calendar" /><h2>Itinerary</h2><span>{all ? `${days.length} days` : longDay(day)}</span></header>
      {!all && <div className="days" role="group" aria-label="Day" ref={strip}>
        {days.map((d) => <button key={d} aria-pressed={d === day} aria-label={longDay(d)} onClick={() => view.pickDay(d)}>
          {weekdayOf(d)}<b>{Number(d.slice(8))}</b></button>)}
      </div>}
      {all
        ? days.map((d) => <section key={d} className="fullday">
          <h3><span>{longDay(d)}</span>{canEdit && <button className="more" aria-label={`Add to ${longDay(d)}`} onClick={() => add(d)}>Add</button>}</h3>
          <Day day={d} view={view} /></section>)
        : <Day day={day} view={view} />}
      <footer>
        {canEdit && !all && <button className="more" onClick={() => add(day)}>Add to this day</button>}
        {days.length > 1 && <button className="more" onClick={() => setAll(!all)}>{all ? 'See one day' : 'See all days'}</button>}
      </footer>
    </section>
  )
}
