import { Badge, Icon } from '../Icon'
import type { Item } from '../supabase'
import { eventIcon } from './eventIcons'
import { InsideBullets } from './EventPlaces'
import { fromHere } from './travel'
import type { TripView } from './view'

// One thing without a day, with its own way there from wherever the phone is.
export function ItemRow({ item, when, note, view }: { item: Item; when?: string; note?: string | null; view: TripView }) {
  const maps = item.kind === 'note' ? null : fromHere(item, item.travel_mode)
  return <li className="extra"><button onClick={() => view.open({ sheet: 'event', id: item.id })}>
    <Badge name={eventIcon(item)} /><span className="name">{item.title}{note && <small>{note}</small>}</span>{when && <span className="when">{when}</span>}</button>
    {maps && <a className="routelink" href={maps} target="_blank" rel="noopener noreferrer" aria-label={`Directions to ${item.title} from where you are, in Google Maps`}><Icon name="directions" /><span>Directions</span></a>}
    <InsideBullets item={item} onOpen={() => view.open({ sheet: 'event', id: item.id })} /></li>
}
