import { Badge } from '../Icon'
import { clock, longDay, weekdayOf } from '../time'
import { ItemRow } from './ItemRow'
import type { TripView } from './view'

export function DayCard({ view }: { view: TripView }) {
  const { days, day, items, canEdit } = view
  const onDay = items.filter((i) => i.day === day)
  const planB = onDay.filter((i) => i.plan === 'B')
  return (
    <section className="card">
      <header><Badge name="calendar" /><h2>Itinerary</h2><span>{longDay(day)}</span></header>
      <div className="days" role="group" aria-label="Day">
        {days.map((d) => <button key={d} aria-pressed={d === day} onClick={() => view.pickDay(d)}>
          {weekdayOf(d)}<b>{Number(d.slice(8))}</b></button>)}
      </div>
      <ul>{onDay.filter((i) => i.plan === 'A').map((i) => <ItemRow key={i.id} item={i} when={clock(i.start_time)} view={view} />)}</ul>
      {onDay.length === 0 && <p className="empty">Nothing planned for this day yet.</p>}
      {planB.length > 0 && <><h3>Plan B</h3><ul>{planB.map((i) => <ItemRow key={i.id} item={i} when={clock(i.start_time)} view={view} />)}</ul></>}
      {canEdit && <button className="more" onClick={() => view.open({ sheet: 'item', kind: 'activity' })}>Add to this day</button>}
    </section>
  )
}
