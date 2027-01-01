import { useState } from 'react'
import { airport } from '../airports'
import { Actions, Delete, Line } from '../Form'
import { Sheet } from '../Sheet'
import { supabase, type Item } from '../supabase'
import { clock, dayAndDate } from '../time'
import { useSave } from '../tools/live'
import { addedBy } from './addedBy'
import { BackupFor, BackupsSheet } from './BackupList'
import { backupsOf, isBackup } from './backups'
import { EventIcon } from './EventIcon'
import { FlightCard } from './FlightCard'
import { AddInside, InsideRows } from './EventPlaces'
import { canHold, entrance } from './inside.ts'
import { ItemBits, ItemLines } from './ItemExtras'
import { PriorityRow } from './Priority'
import { isRide } from './schedule'
import { fromHere } from './travel'
import type { TripView } from './view'

function when(i: Item) {
  if (!i.day) return isBackup(i) ? i.backup_reason ?? 'A backup' : i.extra_day ? `Extra for ${dayAndDate(i.extra_day)}` : 'Extra for any day'
  const hours = i.start_time && `${clock(i.start_time)}${i.end_time ? ` to ${clock(i.end_time)}` : ''}`
  // An older reservation can have a time of its own.
  const held = i.reserved_time && i.reserved_time.slice(0, 5) !== i.start_time?.slice(0, 5) && `booked for ${clock(i.reserved_time)}`
  return `${dayAndDate(i.day)}${hours ? ` at ${hours}` : ''}${held ? `, ${held}` : ''}`
}

// One event: when, where, and what was added to it. It takes any item, with or without a day.
// What it costs is in Costs. Ways to get somewhere have their own sheets, TravelSheet and Transfers.
export function EventSheet({ id, view, onClose }: { id: string; view: TripView; onClose: () => void }) {
  const [backups, setBackups] = useState(false)
  const [adding, setAdding] = useState(false)
  const { busy, error, save } = useSave()
  const i = view.items.find((x) => x.id === id)
  if (!i) return null
  const flight = view.flights.find((f) => f.item_id === i.id)
  const stay = i.kind === 'lodging'
  // A stay's popup is the fullest, so there it shares the address's lines.
  const by = addedBy(view, i)
  const spares = backupsOf(i, view.items)
  const backable = view.canEdit && !flight && Boolean(i.day) && (i.plan === 'A' || Boolean(i.fork_id)) && i.kind !== 'note' && !isRide(i)
  // Without a place of its own, the first one inside is where to go.
  const maps = fromHere(flight ? { title: '', address: `${flight.from_airport} airport` } : i.kind === 'note' ? undefined : i, i.travel_mode) ?? fromHere(i.places && entrance(i), i.travel_mode)
  // Its files stay in Documents, and what it cost stays in Costs.
  const remove = async () => { if (await save(() => supabase.from('items').delete().eq('id', id), "Couldn't delete it. Try again.")) { onClose(); void view.reload() } }
  return (
    <Sheet title={flight ? `Flight to ${airport(flight.to_airport)?.city ?? flight.to_airport}` : i.title} icon={i.kind !== 'note' && <EventIcon item={i} view={view} />} onClose={onClose}>
      {flight ? <><FlightCard f={flight} view={view} />{by && <p className="under">{by}</p>}</>
        : <p className="under">{!(stay && i.day) && <span>{when(i)}</span>}{i.address && <span>{i.address}{stay && by && <> · <span className="together">{by}</span></>}</span>}{by && !(stay && i.address) && <span>{by}</span>}</p>}
      <ItemLines item={i} view={view} addNotes before={<><InsideRows item={i} view={view} />{stay && i.day && <>
        {i.bags_time && <Line icon="bag" title={`Drop bags ${dayAndDate(i.day)}`} value={clock(i.bags_time)} />}
        <Line icon="calendar" title={`Check in ${dayAndDate(i.day)}`} value={clock(i.start_time)} />
        {i.end_day && <Line icon="calendar" title={`Check out ${dayAndDate(i.end_day)}`} value={clock(i.end_time)} />}
      </>}{i.kind !== 'note' && <PriorityRow item={i} view={view} />}</>}>
        {spares.length > 0 && <Line icon="bulb" title={`${spares.length === 1 ? 'Backup' : 'Backups'}: ${spares.map((b) => b.title).join(', ')}`} onClick={() => setBackups(true)} />}
      </ItemLines>
      <BackupFor item={i} view={view} onDone={onClose} />
      <ItemBits item={i} view={view} onBackup={backable ? () => setBackups(true) : undefined} onPlace={view.canEdit && canHold(i) ? () => setAdding(true) : undefined} />
      {error && <p role="alert" className="error">{error}</p>}
      <Actions>
        {maps && <a className="button primary" href={maps} target="_blank" rel="noopener noreferrer">Directions</a>}
        {!maps && view.canEdit && i.kind !== 'note' && <button className="primary" onClick={() => view.open({ sheet: 'item', kind: i.kind, item: i })}>Add address</button>}
        {view.canEdit && <button className={i.kind === 'note' ? 'wide' : undefined} onClick={() => view.open({ sheet: 'item', kind: i.kind, item: i })}>Edit</button>}
        {view.canEdit && <Delete sure="Sure?" disabled={busy} onDelete={() => void remove()} />}
      </Actions>
      {adding && <AddInside item={i} view={view} onClose={() => setAdding(false)} />}
      {backups && <BackupsSheet event={i} view={view} onSwapped={(now) => { setBackups(false); view.open({ sheet: 'event', id: now.id }) }}
        onFork={(id) => { setBackups(false); void view.forks.reload(); view.open({ sheet: 'fork', id }) }} onClose={() => setBackups(false)} />}
    </Sheet>
  )
}
