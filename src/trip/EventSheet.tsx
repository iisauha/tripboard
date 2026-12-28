import { useState, type ReactNode } from 'react'
import { Line, Lines } from '../Form'
import { Icon, type IconName } from '../Icon'
import { Sheet } from '../Sheet'
import type { Item } from '../supabase'
import { clock, longDay } from '../time'
import { AttachmentsSection } from '../tools/Attachments'
import { Bookings } from '../tools/Bookings'
import { BackupFor, BackupsSheet } from './BackupList'
import { backupsOf } from './backups'
import { FlightCard } from './FlightCard'
import { linkName, linksOf, mapsSearch } from './links'
import type { Event } from './schedule'
import { statusOf } from './ScheduleDay'
import { length, price } from './Timeline'
import { Travel } from './Travel'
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

// Everything about one event. The itinerary shows only a row for it. Airport rides have their
// own sheet, in Transfers.tsx.
export function EventSheet({ event: { item: i, flight, way, layover }, view, onSwapped, onFork, onClose }: {
  event: Event; view: TripView; onSwapped: (now: Item) => void; onFork: (id: string) => void; onClose: () => void
}) {
  const [backing, setBacking] = useState(false)
  const backups = backupsOf(i, view.items)
  const canBack = !flight && Boolean(i.day) && (i.plan === 'A' || Boolean(i.fork_id)) && (view.canEdit || backups.length > 0)
  const stay = i.kind === 'lodging'
  const travels = !flight && i.kind !== 'note' && Boolean(i.day) && (view.canEdit || Boolean(i.travel_mode || i.travel_minutes || way.from))
  const status = statusOf(i)
  const cost = price(i)
  const hours = i.start_time && `${clock(i.start_time)}${i.end_time ? ` to ${clock(i.end_time)}` : ''}`
  return (
    <Sheet title={i.title} onClose={onClose}>
      {flight && <FlightCard f={flight} view={view} />}
      <ul className="facts">
        {!flight && i.day && (stay ? <>
          <Fact icon="calendar" note={i.start_time && `From ${clock(i.start_time)}`}>Check in {longDay(i.day)}</Fact>
          {i.end_day && <Fact icon="calendar" note={i.end_time && `By ${clock(i.end_time)}`}>Check out {longDay(i.end_day)}</Fact>}
        </> : <Fact icon="calendar" note={hours}>{longDay(i.day)}</Fact>)}
        {layover && <Fact icon="walk" note={layover.minutes < 90 ? <b className="bad">That's short. Check that both flights are on one booking.</b> : undefined}>
          {length(layover.minutes)} to change planes at {layover.from.to_airport}</Fact>}
        {i.address && <Fact icon="pin" href={mapsSearch(i.address)}>{i.address}</Fact>}
        {(status || i.optional || i.status === 'done') && <Fact icon="check" note={i.optional && "Only if there's time"}>
          {status ? <b className={status.tone}>{status.text}</b> : i.status === 'done' ? 'Done' : 'Optional'}</Fact>}
        {cost && <Fact icon="wallet">{cost}</Fact>}
        {linksOf(i).map((u) => <Fact key={u} icon="link" href={u}>{linkName(u)}</Fact>)}
      </ul>
      {travels && <Travel key={`travel-${i.id}`} item={i} way={way} view={view} />}
      {canBack && <Lines><Line icon="bulb" title={backups.length ? `${backups.length === 1 ? 'Backup' : 'Backups'}: ${backups.map((b) => b.title).join(', ')}` : 'Add a backup'} onClick={() => setBacking(true)} /></Lines>}
      {backing && <BackupsSheet event={i} view={view} onSwapped={(now) => { setBacking(false); onSwapped(now) }} onFork={onFork} onClose={() => setBacking(false)} />}
      <BackupFor item={i} view={view} onDone={onClose} />
      {i.notes && <Notes text={i.notes} />}
      {i.kind !== 'note' && <Bookings key={i.id} item={i} view={view} />}
      <AttachmentsSection itemId={i.id} view={view} />
      {view.canEdit && <div className="editbar"><button className="primary" onClick={() => view.open({ sheet: 'item', kind: i.kind, item: i })}>Edit</button></div>}
    </Sheet>
  )
}
