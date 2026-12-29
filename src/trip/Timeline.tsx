import type { ReactNode } from 'react'
import { Badge, Icon, type IconName } from '../Icon'
import type { Item, Priority } from '../supabase'
import { priorityNames } from './priorityNames'
import './timeline.css'
import './priority.css'

export const length = (m: number) => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`

export function price(i: Item) {
  if (i.cost_per_person === null || !i.currency) return null
  const n = Number(i.cost_per_person)
  if (!n) return 'Free'
  const amount = n.toLocaleString(undefined, { style: 'currency', currency: i.currency, minimumFractionDigits: n % 1 ? 2 : 0 })
  return `${i.cost_estimated ? 'About ' : ''}${amount} each`
}

export type Row = {
  icon: IconName; title: string; done?: boolean
  // One short line under the name, and whether a ticket or photo is inside.
  detail?: string; file?: boolean
  // Leads that line, and shades the row through its `li`.
  priority?: Priority | null
  // On the right: a time, or the one thing that needs a look, in color.
  when?: ReactNode; tone?: 'good' | 'todo' | 'bad'
  // A way to get somewhere has its route there instead, one tap from Google Maps.
  route?: string | null
  // Travel, which has no clock time of its own here: a small line with a bent arrow, under the event before it. `to` is only read aloud, since the
  // next event already says where. Minutes someone set are not approximate, and `edit` shows that a
  // tap changes it.
  way?: { to?: string; minutes: number | null; typed?: boolean; edit?: boolean }
}

export const RedX = () => <svg className="redx" viewBox="0 0 36 36" aria-hidden="true"><path d="M6 6 30 30M30 6 6 30" /></svg>
export const CrossIcon = ({ icon, done }: { icon: IconName; done?: boolean }) => <span className="rowicon"><Badge name={icon} />{done && <RedX />}</span>
// An icon that is a checkbox too, for an event or a whole day.
export const CrossOff = ({ icon, done, title, onCross }: { icon: IconName; done?: boolean; title: string; onCross: () => void }) => (
  <button className="crossoff" role="checkbox" aria-checked={Boolean(done)} aria-label={`Done: ${title}`} onClick={onCross}><CrossIcon icon={icon} done={done} /></button>
)

// Travel between two events. Without onOpen there is nothing more to see than its route.
function WayRow({ row: r, way, onOpen, onCross }: { row: Row; way: NonNullable<Row['way']>; onOpen?: () => void; onCross?: () => void }) {
  const icon = <span className="rowicon"><svg className="bend" viewBox="0 0 36 36" aria-hidden="true"><path d="M13 7v9.5a3 3 0 0 0 3 3h12M23.5 14.5l5 5-5 5" /></svg>{r.done && <RedX />}</span>
  const text = <><span className="waytitle">{r.title}{way.to && <span className="hidden"> to {way.to}</span>}{r.done && !onCross && <span className="hidden"> (done)</span>}</span>
    {way.minutes !== null && <span className="about">{'\u00a0'}({!way.typed && 'approx '}{length(way.minutes)})</span>}{r.file && <Icon name="ticket" />}{way.edit && <Icon name="down" />}</>
  const look = r.done ? 'wayhead done' : 'wayhead'
  return (
    <div className="stop way">
      {onCross ? <button className="waycross" role="checkbox" aria-checked={Boolean(r.done)} aria-label={`Done: ${r.title}${way.to ? ` to ${way.to}` : ''}`} onClick={onCross}>{icon}</button> : <span className="waycross">{icon}</span>}
      {onOpen ? <button className={look} onClick={onOpen}>{text}</button> : <span className={look}>{text}</span>}
      {r.route && <a className="routelink" href={r.route} target="_blank" rel="noopener noreferrer" aria-label={`Route: ${r.title}${way.to ? ` to ${way.to}` : ''}, in Google Maps`}><Icon name="directions" /><span>Route</span></a>}
      {r.tone === 'good' && <span className="when good">{r.when}</span>}
    </div>
  )
}

// Every event looks like this, whatever it is, and is always as tall. The rest is a tap away.
// Its icon is also its checkbox, for anyone who can change the trip.
export const EventRow = ({ row: r, onOpen, onCross }: { row: Row; onOpen?: () => void; onCross?: () => void }) => {
  if (r.way) return <WayRow row={r} way={r.way} onOpen={onOpen} onCross={onCross} />
  const icon = <CrossIcon icon={r.icon} done={r.done} />
  return (
    <div className="stop">
      {onCross && <CrossOff icon={r.icon} done={r.done} title={r.title} onCross={onCross} />}
      <button className={r.done ? 'stophead done' : 'stophead'} onClick={onOpen}>
        {!onCross && icon}<span className="name"><span>{r.title}{r.done && !onCross && <span className="hidden"> (done)</span>}</span>
          {(r.detail || r.file || r.priority) && <small>{r.priority && <span className="priorityword">{priorityNames[r.priority]}</span>}{r.priority && (r.detail || r.file) && ' · '}{r.file && <Icon name="ticket" />}{r.detail ?? (r.file && 'Ticket or file')}</small>}</span>
        {r.when && !r.route && <span className={r.tone ? `when ${r.tone}` : 'when'}>{r.when}</span>}
      </button>
      {r.route && <a className="routelink" href={r.route} target="_blank" rel="noopener noreferrer" aria-label={`Route: ${r.title}, in Google Maps`}><Icon name="directions" />Route</a>}
    </div>
  )
}
