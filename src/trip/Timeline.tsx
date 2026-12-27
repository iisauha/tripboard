import type { ReactNode } from 'react'
import { Badge, Icon, type IconName } from '../Icon'
import { legEstimate, legUrl, routeStops } from '../maps/routes'
import type { Item, TravelMode } from '../supabase'
import { shortBy } from './order'
import './timeline.css'

export const travelModes: [TravelMode, string][] = [
  ['walk', 'Walk'], ['transit', 'Transit'], ['taxi', 'Taxi'], ['drive', 'Drive'], ['bike', 'Bike'], ['train', 'Train'], ['ferry', 'Ferry'], ['shuttle', 'Shuttle'],
]
const byMode: Record<TravelMode, string> = {
  walk: 'walk', transit: 'by transit', taxi: 'by taxi', drive: 'drive', bike: 'bike ride', train: 'by train', ferry: 'by ferry', shuttle: 'by shuttle',
}
export const modeIcon = (m: TravelMode): IconName => (m === 'shuttle' ? 'transit' : m)
export const RideBadge = ({ mode }: { mode: TravelMode }) => <span className="badge transport"><Icon name={modeIcon(mode)} /></span>
export const length = (m: number) => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`

export function price(i: Item) {
  if (i.cost_per_person === null || !i.currency) return null
  const n = Number(i.cost_per_person)
  if (!n) return 'Free'
  const amount = n.toLocaleString(undefined, { style: 'currency', currency: i.currency, minimumFractionDigits: n % 1 ? 2 : 0 })
  return `${i.cost_estimated ? 'About ' : ''}${amount} each`
}

// How to get to a stop. `prev` is the row above. `from` is the last stop with a place,
// so a note or a rest in between doesn't break the directions.
export type Way = { prev?: Item; from?: Item }
export function travelTo(item: Item, { prev, from }: Way) {
  const { travel_mode: mode, travel_minutes: mins, travel_note: note } = item
  const directions = from && routeStops([from, item]).length === 2 ? legUrl(from, item, mode ?? 'walk') : null
  const guess = from && !mins ? legEstimate(from, item) : null
  const walkable = guess && (mode === 'walk' || (!mode && guess.walkMinutes <= 45))
  const label = mode && travelModes.find(([m]) => m === mode)![1]
  const text = mins ? `${length(mins)} ${mode ? byMode[mode] : 'travel'}`
    : walkable ? `About ${length(Math.max(1, guess.walkMinutes))} walk`
    : guess ? `${label ? `${label}, about` : 'About'} ${guess.km < 10 ? guess.km.toFixed(1) : Math.round(guess.km)} km`
    : label
  if (!text && !note && !directions) return null
  return { text, note, directions, icon: modeIcon(mode ?? 'walk'), short: shortBy(prev, item) }
}

export type Row = {
  icon: IconName; mode?: TravelMode | null; title: string; when?: string | null
  // At most one thing that needs a look, in color, ahead of the plain detail.
  status?: { text: string; tone: 'good' | 'todo' | 'bad' } | null; detail?: string | null; done?: boolean
}

// Every event looks like this, whatever it is. The rest is a tap away.
export const EventRow = ({ row: r, mark, onOpen }: { row: Row; mark?: ReactNode; onOpen: () => void }) => (
  <button className={r.done ? 'stophead done' : 'stophead'} onClick={onOpen}>
    {r.mode ? <RideBadge mode={r.mode} /> : <Badge name={r.icon} />}
    <span className="name"><span>{r.title}</span>
      {(r.status || r.detail) && <small>{r.status && <b className={r.status.tone}>{r.status.text}</b>}{r.status && r.detail && ' · '}{r.detail}</small>}</span>
    {(r.when || mark) && <span className="when">{r.when}{mark}</span>}
  </button>
)
