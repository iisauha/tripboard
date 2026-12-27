import { useEffect, useRef, useState } from 'react'
import { Badge } from '../Icon'
import { DayMap } from '../maps/DayMap'
import { DayRoute } from '../maps/DayRoute'
import { CityHead } from '../places/CityHead'
import { longDay, weekdayOf } from '../time'
import { Reorder } from '../tools/Reorder'
import { Boundary } from './Boundary'
import { sortDay } from './order'
import { Timeline } from './Timeline'
import type { TripView } from './view'

// The map only shows for one day at a time, since each map is heavy on a phone.
function Day({ day, view, map }: { day: string; view: TripView; map?: boolean }) {
  const items = sortDay(view.items.filter((i) => i.day === day))
  const planA = items.filter((i) => i.plan === 'A')
  const planB = items.filter((i) => i.plan === 'B')
  const places = planA.filter((i) => i.kind !== 'flight' && i.kind !== 'note')
  return (
    <>
      {planA.length > 0 && <Timeline items={planA} view={view} />}
      {items.length === 0 && <p className="empty">Nothing planned yet.</p>}
      {planB.length > 0 && <><h3 className="planb">Plan B<small>If you're tired or it rains</small></h3><Timeline items={planB} view={view} /></>}
      {map && <div className="daymapbox">
        <Boundary key={day} message="The map couldn't load. The route links still work."><DayMap items={places} /></Boundary>
        <DayRoute items={places} />
        <Reorder key={`order-${day}`} day={day} items={planA} view={view} />
      </div>}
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
        ? days.map((d, i) => <section key={d} className="fullday">
          <CityHead day={d} after={days[i - 1]} view={view} />
          <h3><span>{longDay(d)}</span>{canEdit && <button className="more" aria-label={`Add to ${longDay(d)}`} onClick={() => add(d)}>Add</button>}</h3>
          <Day day={d} view={view} /></section>)
        : <><CityHead day={day} view={view} /><Day day={day} view={view} map /></>}
      <footer>
        {canEdit && !all && <button className="more" onClick={() => add(day)}>Add to this day</button>}
        {days.length > 1 && <button className="more" onClick={() => setAll(!all)}>{all ? 'See one day' : 'See all days'}</button>}
      </footer>
    </section>
  )
}
