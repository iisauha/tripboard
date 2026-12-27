import { Badge, Icon } from '../Icon'
import { useRows } from '../tools/live'
import { UndecidedRows } from './BackupList'
import { undecided } from './backups'
import { ItemRow } from './ItemRow'
import type { OptionGroup } from '../supabase'
import type { TripView } from './view'
import './unscheduled.css'

// Places without a day, folded away under the itinerary. Options in a group are left out,
// because they wait for a choice: rides by their flight, backups on their event, and
// a choice nobody has made yet in one row of its own.
export function Unscheduled({ view }: { view: TripView }) {
  const items = view.items.filter((i) => !i.day && i.kind !== 'flight' && !i.option_group_id)
  const groups = useRows<OptionGroup>(view.trip.id, 'option_groups', '*', 'title')
  const choices = undecided(groups.rows ?? [], view.items)
  if (!items.length && !choices.length) return null
  const city = (id: string | null) => view.cities.find((c) => c.id === id)?.name
  return (
    <details className="card unscheduled">
      <summary><Badge name="pin" /><h2>Not scheduled yet</h2><span>{items.length + choices.length}</span><Icon name="down" /></summary>
      <ul><UndecidedRows view={view} choices={choices} onChanged={() => void groups.reload()} />{items.map((i) => <ItemRow key={i.id} item={i} when=""
        note={[i.status === 'to_book' && 'Needs booking', city(i.city_id)].filter(Boolean).join(', ') || 'Tap to pick a day'} view={view} />)}</ul>
    </details>
  )
}
