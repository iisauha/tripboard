import { useState } from 'react'
import { Actions } from '../Form'
import { Icon } from '../Icon'
import { Sheet } from '../Sheet'
import type { TravelMode } from '../supabase'
import { nameOfStop, type DayRoute, type Ends } from './dayRoute.ts'
import { RoutePicker } from './RoutePicker'
import { MOST_STOPS, PHONE_STOPS } from './routes'
import './maps.css'

const HOW: Partial<Record<TravelMode, string>> = { walk: 'on foot', drive: 'by car', bike: 'by bike', transit: 'by transit', train: 'by train', ferry: 'by ferry' }
const away = { target: '_blank', rel: 'noopener noreferrer' }

// The last row of a day: its stops as one route in Google Maps. "Open" goes straight there, and
// the rest of the row opens the sheet that says where the route starts and ends.
export function RouteRow({ route, error, onPick }: { route: DayRoute; error?: string; onPick: (ends: Ends) => void }) {
  const [choosing, setChoosing] = useState(false)
  const parts = route.parts(matchMedia('(pointer: coarse)').matches ? PHONE_STOPS : MOST_STOPS)
  const { stops, all, from, to, missing, whole } = route
  const cut = from > 0 || to < all.length - 1
  if (!parts.length && !cut) return null
  const count = `${stops.length} stops ${HOW[route.mode] ?? ''}`
  // What the route leaves out matters more than its length.
  const detail = missing.length === 1 ? `${missing[0]} has no place yet` : missing.length ? `${missing.length} events have no place yet`
    : cut ? `${nameOfStop(all[from]!)} to ${nameOfStop(all[to]!)}` : count
  const title = cut ? 'Day route' : 'Whole day route'
  const open = <><Icon name="directions" />Open</>
  return <><div className="stop routerow">
    <button className="stophead" onClick={() => setChoosing(true)}>
      <span className="badge transport"><Icon name="directions" /></span>
      <span className="name"><span>{title}<Icon name="down" /></span><small>{detail}</small></span>
    </button>
    {parts.length === 1 ? <a className="routelink" href={parts[0]!.url} aria-label={`Open ${title}`} {...away}>{open}</a>
      : parts.length > 1 && <button className="routelink" aria-label={`Open ${title}`} onClick={() => setChoosing(true)}>{open}</button>}
  </div>
    {choosing && <Sheet title={title} onClose={() => setChoosing(false)}>
      <RoutePicker route={route} onPick={onPick} />
      {error && <p role="alert" className="error">{error}</p>}
      {missing.length > 0 && <p className="maphint">Left out until you add a place: {missing.join(', ')}.</p>}
      {parts.length > 1 && <>
        <p className="maphint">{whole ? "All at once needs the Google Maps app. Without it, a phone's browser may drop stops, so open these in order."
          : "One Google Maps link can't hold all of this, so open these in order."}</p>
        <ul className="rows routeparts">{parts.map((p, n) => <li key={p.from}><a className="stophead" href={p.url} {...away}>
          <span className="slot">{n + 1}</span>
          <span className="name"><span>{p.stops[0]!.title}</span><small>to {p.stops.at(-1)!.title} · {p.to - p.from + 1} stops</small></span><span className="when">{open}</span></a></li>)}</ul>
      </>}
      {!parts.length && <p className="maphint">Only a flight is between these two, so there is no route to open.</p>}
      {(whole || cut) && <div className="routego"><Actions>
        {whole && <a className="button primary" href={whole} {...away}>Open {parts.length > 1 && 'all '}{stops.length} stops</a>}
        {cut && <button type="button" className={whole ? undefined : 'primary'} onClick={() => onPick({ start: null, end: null })}>Whole day</button>}
      </Actions></div>}
    </Sheet>}
  </>
}
