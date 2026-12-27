import type { ReactNode } from 'react'
import { Icon, type IconName } from '../Icon'
import { Sheet } from '../Sheet'
import type { Item } from '../supabase'
import { clock, longDay } from '../time'
import { AttachmentsSection } from '../tools/Attachments'
import { Bookings } from '../tools/Bookings'
import { BackupFor, Backups } from './BackupList'
import { FlightCard } from './FlightCard'
import { linkName, linksOf, mapsSearch } from './links'
import { curb, rideTitle, rideUrl, type Event } from './schedule'
import { statusOf, type OpenRide } from './ScheduleDay'
import { length, price, travelTo } from './Timeline'
import type { TripView } from './view'

const Fact = ({ icon, href, note, children }: { icon: IconName; href?: string; note?: ReactNode; children: ReactNode }) => {
  const text = <><Icon name={icon} /><span className="name">{children}{note && <small>{note}</small>}</span></>
  return <li>{href ? <a href={href} target="_blank" rel="noopener noreferrer">{text}</a> : <div>{text}</div>}</li>
}

function Notes({ text }: { text: string }) {
  const lines = text.split('\n').map((l) => l.replace(/^\s*[-*•]\s+/, '').trim()).filter(Boolean)
  if (lines.length === 1) return <p className="notes">{lines[0]}</p>
  return <ul className="notes">{lines.map((l, n) => <li key={n}>{l}</li>)}</ul>
}

// Everything about one event. The itinerary shows only a row for it.
export function EventSheet({ event: { item: i, flight, ride, way, layover }, view, onRide, onSwapped, onClose }: {
  event: Event; view: TripView; onRide: OpenRide; onSwapped: (now: Item) => void; onClose: () => void
}) {
  const stay = i.kind === 'lodging'
  const travel = ride || flight || stay && !i.travel_mode ? null : travelTo(i, way)
  const status = statusOf(i)
  const cost = price(i)
  const route = ride?.place && rideUrl(ride.flight, ride.end, ride.place, i.travel_mode ?? 'taxi')
  const hours = i.start_time && !(ride?.end === 'to_airport' && i.travel_minutes === null) && `${clock(i.start_time)}${i.end_time ? ` to ${clock(i.end_time)}` : ''}`
  return (
    <Sheet title={ride ? rideTitle(i, ride) : i.title} onClose={onClose}>
      {flight && <FlightCard f={flight} view={view} />}
      <ul className="facts">
        {!flight && i.day && (stay ? <>
          <Fact icon="calendar" note={i.start_time && `From ${clock(i.start_time)}`}>Check in {longDay(i.day)}</Fact>
          {i.end_day && <Fact icon="calendar" note={i.end_time && `By ${clock(i.end_time)}`}>Check out {longDay(i.end_day)}</Fact>}
        </> : <Fact icon="calendar" note={hours}>{longDay(i.day)}</Fact>)}
        {layover && <Fact icon="walk" note={layover.minutes < 90 ? <b className="bad">That's short. Check that both flights are on one booking.</b> : undefined}>
          {length(layover.minutes)} to change planes at {layover.from.to_airport}</Fact>}
        {ride && <Fact icon="transport" note={ride.end === 'to_airport' && `Be at ${ride.flight.from_airport} by ${clock(curb(ride.flight, ride.end, ride.group).time)}`}>
          {i.travel_minutes === null ? 'No ride time yet' : `${length(i.travel_minutes)} ride`}</Fact>}
        {ride?.place && <Fact icon="directions" href={route ?? undefined} note={route ? 'Tap for directions' : 'Add its address to get directions'}>
          {ride.end === 'to_airport' ? `${ride.place.title} to ${ride.flight.from_airport}` : `${ride.flight.to_airport} to ${ride.place.title}`}</Fact>}
        {travel && <Fact icon={travel.icon} href={travel.directions ?? undefined} note={<>
          {travel.short > 0 && <b className="bad">{travel.short} min short of what this needs. </b>}{travel.note && `${travel.note}. `}{travel.directions && 'Tap for directions'}</>}>
          {travel.text ?? 'Getting there'}</Fact>}
        {i.address && !ride && <Fact icon="pin" href={mapsSearch(i.address)}>{i.address}</Fact>}
        {(status || i.optional || i.status === 'done') && <Fact icon="check" note={i.optional && "Only if there's time"}>
          {status ? <b className={status.tone}>{status.text}</b> : i.status === 'done' ? 'Done' : 'Optional'}</Fact>}
        {cost && <Fact icon="wallet">{cost}</Fact>}
        {linksOf(i).map((u) => <Fact key={u} icon="link" href={u}>{linkName(u)}</Fact>)}
      </ul>
      <Backups key={`backups-${i.id}`} event={i} view={view} onSwapped={onSwapped} />
      <BackupFor item={i} view={view} onDone={onClose} />
      {i.notes && <Notes text={i.notes} />}
      {ride && view.canEdit && <button className="wide" onClick={() => onRide(ride)}>Change ride</button>}
      {i.kind !== 'note' && <Bookings key={i.id} item={i} view={view} />}
      <AttachmentsSection itemId={i.id} view={view} />
      {view.canEdit && <div className="editbar"><button className="primary" onClick={() => view.open({ sheet: 'item', kind: i.kind, item: i })}>Edit</button></div>}
    </Sheet>
  )
}
