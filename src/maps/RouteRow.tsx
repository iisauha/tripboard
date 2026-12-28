import { useState } from 'react'
import { Icon } from '../Icon'
import { Sheet } from '../Sheet'
import type { TravelMode } from '../supabase'
import type { DayRoute } from './dayRoute.ts'
import { MOST_STOPS, PHONE_STOPS } from './routes'
import './maps.css'

const HOW: Partial<Record<TravelMode, string>> = { walk: 'on foot', drive: 'by car', bike: 'by bike', transit: 'by transit', train: 'by train', ferry: 'by ferry' }
const away = { target: '_blank', rel: 'noopener noreferrer' }
const Open = ({ text }: { text: string }) => <span className="when"><Icon name="directions" />{text}</span>

// The last row of a day: everything above it as one route in Google Maps.
export function RouteRow({ route }: { route: DayRoute }) {
  const [choosing, setChoosing] = useState(false)
  const parts = route.parts(matchMedia('(pointer: coarse)').matches ? PHONE_STOPS : MOST_STOPS)
  if (!parts.length) return null
  const { stops, missing, whole } = route
  // What the route leaves out matters more than its length.
  const detail = missing.length === 1 ? `${missing[0]} has no place yet` : missing.length ? `${missing.length} events have no place yet`
    : `${stops.length} stops ${HOW[route.mode] ?? ''}`
  const row = <>
    <span className="badge transport"><Icon name="directions" /></span>
    <span className="name"><span>Whole day route</span><small>{detail}</small></span>
    <Open text="Open" />
  </>
  if (parts.length === 1) return <a className="stophead routerow" href={parts[0]!.url} {...away}>{row}</a>
  return <>
    <button className="stophead routerow" onClick={() => setChoosing(true)}>{row}</button>
    {choosing && <Sheet title="Whole day route" onClose={() => setChoosing(false)}>
      {missing.length > 0 && <p className="lead">Left out until you add a place: {missing.join(', ')}.</p>}
      {whole && <a className="button primary openall" href={whole} {...away}>Open all {stops.length} stops</a>}
      <p className="maphint">{whole ? "That needs the Google Maps app. Without it, a phone's browser may drop stops, so open these in order."
        : "One Google Maps link can't hold this whole day, so open these in order."}</p>
      <ul className="rows routeparts">{parts.map((p, n) => <li key={p.from}><a className="stophead" href={p.url} {...away}>
        <span className="slot">{n + 1}</span>
        <span className="name"><span>{p.stops[0]!.title}</span><small>to {p.stops.at(-1)!.title} · {p.to - p.from + 1} stops</small></span><Open text="Open" /></a></li>)}</ul>
    </Sheet>}
  </>
}
