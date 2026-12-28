import { Badge } from '../Icon'
import type { Item } from '../supabase'
import { eventIcon } from './eventIcons'
import type { TripView } from './view'

export const ItemRow = ({ item, when, note, view }: { item: Item; when: string; note?: string; view: TripView }) => (
  <li><button onClick={() => view.open({ sheet: 'event', id: item.id })}>
    <Badge name={eventIcon(item)} /><span className="name">{item.title}{note && <small>{note}</small>}</span>{when && <span className="when">{when}</span>}</button></li>
)
