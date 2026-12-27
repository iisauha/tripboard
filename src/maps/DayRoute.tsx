import { useState } from 'react'
import { DESKTOP_STOPS, legEstimate, PHONE_STOPS, routeLegs, routeStops, type Stop } from './routes'
import { Icon } from '../Icon'
import type { TravelMode } from '../supabase'
import './maps.css'

const MODES: [TravelMode | undefined, string][] = [[undefined, 'Planned'], ['walk', 'Walk'], ['drive', 'Drive'], ['transit', 'Transit']]
const HOW: Record<string, string> = { walking: 'on foot', driving: 'by car', bicycling: 'by bike', transit: 'by transit' }

// Pass the day's Plan A items in order, the same list DayMap gets.
export function DayRoute({ items }: { items: Stop[] }) {
  const [allDay, setAllDay] = useState<TravelMode>()
  const maxStops = window.matchMedia('(pointer: coarse)').matches ? PHONE_STOPS : DESKTOP_STOPS
  const legs = routeLegs(items, maxStops, allDay)
  if (!legs.length) return null
  const stops = routeStops(items)
  const hops = stops.slice(1).map((s, i) => legEstimate(stops[i]!, s)?.km)
  const km = hops.reduce<number>((sum, n) => sum + (n ?? 0), 0)
  return (
    <div className="dayroute">
      <div className="modes" role="group" aria-label="Travel by">
        {MODES.map(([m, label]) => <button key={label} type="button" aria-pressed={m === allDay} onClick={() => setAllDay(m)}>{label}</button>)}
      </div>
      <ul className="routelinks">{legs.map((l) => <li key={l.from}>
        <a href={l.url} target="_blank" rel="noreferrer"><Icon name="directions" /><span className="name">
          <b>{legs.length === 1 ? 'Open the route in Google Maps' : `Stops ${l.from} to ${l.to} ${HOW[l.mode]}`}</b>
          <small>{l.stops[0]!.title} to {l.stops.at(-1)!.title}</small></span><Icon name="right" /></a></li>)}</ul>
      {legs.length > 1 && <p className="maphint">Each link opens in Google Maps. It takes up to {maxStops} stops per link here, and one transit trip at a time.</p>}
      {km > 0 && !hops.includes(undefined) && <p className="maphint">About {km < 10 ? km.toFixed(1) : Math.round(km)} km in all, estimated from straight lines.</p>}
    </div>
  )
}
