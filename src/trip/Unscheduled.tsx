import { Badge, Icon } from '../Icon'
import { ItemRow } from './ItemRow'
import type { TripView } from './view'
import './unscheduled.css'

// Places without a day, folded away under the itinerary. Options in a group are left out,
// because they wait for a choice: rides by their flight, and decisions with the group.
export function Unscheduled({ view }: { view: TripView }) {
  const items = view.items.filter((i) => !i.day && i.kind !== 'flight' && !i.option_group_id)
  if (!items.length) return null
  const city = (id: string | null) => view.cities.find((c) => c.id === id)?.name
  return (
    <details className="card unscheduled">
      <summary><Badge name="pin" /><h2>Not scheduled yet</h2><span>{items.length}</span><Icon name="down" /></summary>
      <ul>{items.map((i) => <ItemRow key={i.id} item={i} when=""
        note={[i.status === 'to_book' && 'Needs booking', city(i.city_id)].filter(Boolean).join(', ') || 'Tap to pick a day'} view={view} />)}</ul>
    </details>
  )
}
