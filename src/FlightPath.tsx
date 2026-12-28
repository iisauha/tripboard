import { airport } from './airports'
import { Icon } from './Icon'
import { clock, duration } from './time'
import './flights.css'

type Stop = { code: string; time: string }
// A flight at a glance: where from, where to, and both local times ("18:30").
export function FlightPath({ number, from, to, departsAt, arrivesAt }: { number: string; from: Stop; to: Stop; departsAt: string; arrivesAt: string }) {
  const end = ({ code, time }: Stop) => <div className="end"><small>{airport(code)?.city ?? 'Airport'}</small><b>{code}</b><span>{clock(time)}</span></div>
  return <div className="flightpath">{end(from)}
    <div className="line"><small>{number}</small><i><Icon name="flight" /></i><small>{duration(departsAt, arrivesAt)}</small></div>{end(to)}</div>
}
