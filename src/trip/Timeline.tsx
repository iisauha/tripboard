import { Badge, Icon } from '../Icon'
import { clock, clockIn } from '../time'
import type { Item, TravelMode } from '../supabase'
import { legEstimate, legUrl, routeStops } from '../maps/routes'
import { linkName, linksOf, mapsSearch } from './links'
import { shortBy } from './order'
import { Attachments, hasAttachments } from '../tools/Attachments'
import type { TripView } from './view'
import './timeline.css'

export const travelModes: [TravelMode, string][] = [
  ['walk', 'Walk'], ['transit', 'Transit'], ['taxi', 'Taxi'], ['drive', 'Drive'], ['bike', 'Bike'], ['train', 'Train'], ['ferry', 'Ferry'],
]
const byMode: Record<TravelMode, string> = {
  walk: 'walk', transit: 'by transit', taxi: 'by taxi', drive: 'drive', bike: 'bike ride', train: 'by train', ferry: 'by ferry',
}
const length = (m: number) => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`

// `prev` is the row above. `from` is the last stop with a place, so a note or a
// rest in between doesn't break the directions.
function Leg({ item, prev, from }: { item: Item; prev?: Item; from?: Item }) {
  const { travel_mode: mode, travel_minutes: mins, travel_note: note } = item
  const routed = from && routeStops([from, item]).length === 2 ? legUrl(from, item, mode ?? 'walk') : null
  const guess = from && !mins ? legEstimate(from, item) : null
  if (!mode && !mins && !note && !guess && !routed) return null
  const label = mode ? travelModes.find(([m]) => m === mode)![1] : 'Travel'
  const short = shortBy(prev, item)
  const walkable = guess && (mode === 'walk' || (!mode && guess.walkMinutes <= 45))
  const away = guess && (walkable ? `About ${length(Math.max(1, guess.walkMinutes))} walk`
    : `${mode ? `${label}, about` : 'About'} ${guess.km < 10 ? guess.km.toFixed(1) : Math.round(guess.km)} km`)
  return (
    <li className="leg">
      <span className="legicon">{(mode || walkable) && <Icon name={mode ?? 'walk'} />}</span>
      <span>
        {mins ? `${length(mins)} ${mode ? byMode[mode] : 'travel'}` : away ?? label}
        {note && <small>{note}</small>}
        {short > 0 && <small className="tight">{short} min short of what this needs</small>}
      </span>
      {routed && <a className="directions" href={routed} target="_blank" rel="noopener noreferrer" aria-label={`Directions to ${item.title}`} title="Directions"><Icon name="directions" /></a>}
    </li>
  )
}

function price(i: Item) {
  if (i.cost_per_person === null || !i.currency) return null
  const n = Number(i.cost_per_person)
  if (!n) return 'Free'
  const amount = n.toLocaleString(undefined, { style: 'currency', currency: i.currency, minimumFractionDigits: n % 1 ? 2 : 0 })
  return `${i.cost_estimated ? 'About ' : ''}${amount} each`
}

function Notes({ text }: { text: string }) {
  const lines = text.split('\n').map((l) => l.replace(/^\s*[-*•]\s+/, '').trim()).filter(Boolean)
  if (lines.length === 1) return <p className="notes">{lines[0]}</p>
  return <ul className="notes">{lines.map((l, n) => <li key={n}>{l}</li>)}</ul>
}

function Stop({ item: i, view }: { item: Item; view: TripView }) {
  const links = linksOf(i)
  const cost = price(i)
  const flight = view.flights.find((f) => f.item_id === i.id)
  const facts = flight || i.reserved_time || cost || i.optional || i.status !== 'idea'
  return (
    <li className={`stop ${i.status}`}>
      <button className="stophead" onClick={() => view.open({ sheet: 'item', kind: i.kind, item: i })}>
        <Badge name={i.kind} />
        <span className="name">{flight ? `${flight.from_airport} → ${flight.to_airport}` : i.title}</span>
        <span className="when">{clock(i.start_time)}{i.end_time && <small>to {clock(i.end_time)}</small>}</span>
      </button>
      {(facts || i.address || i.notes || links.length > 0 || hasAttachments(view, i.id)) && <div className="stopbody">
        {facts && <p className="facts">
          {flight && <span>{flight.flight_number}, lands {clockIn(flight.arrives_at, flight.to_time_zone)}</span>}
          {i.reserved_time && <span className="reserved">Reserved for {clock(i.reserved_time)}</span>}
          {i.status === 'to_book' && <span className="tobook">Needs booking</span>}
          {i.status === 'booked' && !i.reserved_time && <span className="reserved">Booked</span>}
          {i.status === 'done' && <span>Done</span>}
          {cost && <span>{cost}</span>}
          {i.optional && <span>Optional</span>}
        </p>}
        {i.address && <a className="address" href={mapsSearch(i.address)} target="_blank" rel="noopener noreferrer">{i.address}</a>}
        {i.notes && <Notes text={i.notes} />}
        {links.length > 0 && <p className="links">{links.map((u) => (
          <a key={u} href={u} target="_blank" rel="noopener noreferrer"><Icon name="link" />{linkName(u)}</a>))}</p>}
        <Attachments itemId={i.id} view={view} />
      </div>}
    </li>
  )
}

export const Timeline = ({ items, view }: { items: Item[]; view: TripView }) => (
  <ol className="timeline">
    {items.flatMap((i, n) => [<Leg key={`${i.id}-leg`} item={i} prev={items[n - 1]}
      from={items.slice(0, n).filter((x) => routeStops([x]).length > 0).at(-1)} />, <Stop key={i.id} item={i} view={view} />])}
  </ol>
)
