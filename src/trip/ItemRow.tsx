import { Badge } from '../Icon'
import type { Item } from '../supabase'
import type { TripView } from './view'

export const ItemRow = ({ item, when, view }: { item: Item; when: string; view: TripView }) => (
  <li><button onClick={() => view.open({ sheet: 'item', kind: item.kind, item })}>
    <Badge name={item.kind} /><span className="name">{item.title}</span><span className="when">{when}</span></button></li>
)
