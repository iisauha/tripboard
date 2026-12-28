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
}

export const RedX = () => <svg className="redx" viewBox="0 0 36 36" aria-hidden="true"><path d="M6 6 30 30M30 6 6 30" /></svg>
export const CrossIcon = ({ icon, done }: { icon: IconName; done?: boolean }) => <span className="rowicon"><Badge name={icon} />{done && <RedX />}</span>
// An icon that is a checkbox too, for an event or a whole day.
export const CrossOff = ({ icon, done, title, onCross }: { icon: IconName; done?: boolean; title: string; onCross: () => void }) => (
  <button className="crossoff" role="checkbox" aria-checked={Boolean(done)} aria-label={`Done: ${title}`} onClick={onCross}><CrossIcon icon={icon} done={done} /></button>
)

// Every event looks like this, whatever it is, and is always as tall. The rest is a tap away.
// Its icon is also its checkbox, for anyone who can change the trip.
export const EventRow = ({ row: r, onOpen, onCross }: { row: Row; onOpen: () => void; onCross?: () => void }) => {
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
