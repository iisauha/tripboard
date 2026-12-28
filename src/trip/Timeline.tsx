import type { ReactNode } from 'react'
import { Badge, Icon, type IconName } from '../Icon'
import type { Item } from '../supabase'
import './timeline.css'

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
  // On the right: a time, or the one thing that needs a look, in color.
  when?: ReactNode; tone?: 'good' | 'todo' | 'bad'
  // A way to get somewhere has its route there instead, one tap from Google Maps.
  route?: string | null
}

// Every event looks like this, whatever it is: one line, always as tall. The rest is a tap away.
export const EventRow = ({ row: r, onOpen }: { row: Row; onOpen: () => void }) => (
  <div className="stop">
    <button className={r.done ? 'stophead done' : 'stophead'} onClick={onOpen}>
      <Badge name={r.icon} /><span className="name">{r.title}</span>
      {r.when && !r.route && <span className={r.tone ? `when ${r.tone}` : 'when'}>{r.when}</span>}
    </button>
    {r.route && <a className="routelink" href={r.route} target="_blank" rel="noopener noreferrer" aria-label={`Route: ${r.title}, in Google Maps`}><Icon name="directions" />Route</a>}
  </div>
)
