import { Fragment, useState } from 'react'
import { airport } from '../airports'
import { Icon } from '../Icon'
import { locate } from '../maps/useSpots'
import { citiesOn } from '../places/cities'
import { supabase, type Crossed, type Flight, type Item, type TravelMode } from '../supabase'
import { clock, clockIn, clockRange, longDay, longWeekday } from '../time'
import { useSave } from '../tools/live'
import { crossOf, isCrossed, withCross } from './crossed'
import { detailOf, hasFile, itemDetail } from './details'
import { eventIcon } from './eventIcons'
import { flightTrouble } from './FlightCard'
import { ForkRow } from './Fork'
import { forkSpots } from './forks'
import { InsideBullets } from './EventPlaces'
import { entrance } from './inside.ts'
import { modeName } from './modes'
import { hasLeg, isTravel, rideTitle, rideUrl, wayTo, type Day, type End, type Entry } from './schedule'
import { CrossIcon, CrossOff, EventRow, length, type Row } from './Timeline'
import { wayUrl } from './travel'
import type { TripView } from './view'
import { partOf, setMinutes, wayMinutes, waysOn } from './ways'
import './schedule.css'

export type OpenRide = (ride: { flight: Flight; end: End }) => void

const cityOf = (code: string) => airport(code)?.city ?? code
export const modeIcon = (m: TravelMode | null) => (m === 'shuttle' ? 'transit' : m ?? 'transport')

export function rowOf(e: Entry, d: Day): Row {
  switch (e.type) {
    case 'item': {
      const { flight: f, ride, item } = e
      if (f) {
        const trouble = flightTrouble(f)
        return { icon: 'flight', title: `Fly to ${cityOf(f.to_airport)}`, when: trouble ?? clockIn(f.departs_at, f.from_time_zone), tone: trouble ? 'bad' : undefined }
      }
      // Without a length nobody knows when to leave yet.
      if (ride) return { icon: modeIcon(item.travel_mode), title: rideTitle(item, ride), when: item.travel_minutes === null && ride.end === 'to_airport' ? null : clock(item.start_time) }
      if (isTravel(item)) return { icon: modeIcon(item.travel_mode), title: item.title, when: clock(item.start_time), route: item.start_time ? null : wayUrl(wayTo(d, e.key).from, item, item.travel_mode!) }
      return stopRow(item)
    }
    case 'land': return { icon: 'flight', title: `Land in ${cityOf(e.flight.to_airport)}`, when: clockIn(e.flight.arrives_at, e.flight.to_time_zone) }
    case 'layover': return { icon: 'walk', title: `Change in ${cityOf(e.from.to_airport)}`, when: e.minutes < 90 ? `Only ${length(e.minutes)}` : length(e.minutes), tone: e.minutes < 90 ? 'bad' : undefined }
    case 'bags': return { icon: 'bag', title: `Drop bags at ${e.item.title}`, when: clock(e.item.bags_time ?? null) }
    case 'checkout': return { icon: 'lodging', title: `Check out of ${e.item.title}`, when: clock(e.item.end_time) }
    case 'ride': return { icon: 'transport', title: e.end === 'to_airport' ? `Getting to ${e.flight.from_airport}` : `Getting from ${e.flight.to_airport}`, when: 'Pick a ride', tone: 'todo' }
  }
}
// A stay's end is its check-out, days later.
const whenOf = (i: Item) => (i.start_time && i.end_time && i.kind !== 'lodging' ? clockRange(i.start_time, i.end_time) : clock(i.start_time))
const stopRow = (i: Item): Row => ({ icon: eventIcon(i), title: i.kind === 'lodging' ? `Check in at ${i.title}` : i.title, when: clock(i.start_time) })

export function ScheduleDay({ day: d, done, now, view, onRide }: { day: Day; done: boolean; now?: string; view: TripView; onRide: OpenRide }) {
  const added = view.documents.rows
  const { error, save } = useSave()
  // Shown right away, until the saved trip says the same.
  const [marks, setMarks] = useState<Record<string, boolean>>({})
  const markOf = (id: string, part: Crossed) => marks[`${id} ${part}`] ?? isCrossed(view.items.find((i) => i.id === id), part)
  async function cross(id: string, part: Crossed) {
    const mark = `${id} ${part}`
    if (mark in marks) return // still saving
    const on = !markOf(id, part)
    // Another row of the same event may still be on its way.
    const saved = view.items.find((i) => i.id === id)?.crossed ?? []
    const now = Object.entries(marks).filter(([m]) => m.startsWith(`${id} `)).reduce((all, [m, was]) => withCross(all, m.split(' ')[1] as Crossed, was), saved)
    setMarks((m) => ({ ...m, [mark]: on }))
    if (await save(() => supabase.from('items').update({ crossed: withCross(now, part, on) }).eq('id', id))) await view.reload()
    setMarks(({ [mark]: _, ...rest }) => rest)
  }
  // On a day that is crossed off, every row is. Its own cross waits underneath.
  const crosses = (at: { id: string; part: Crossed } | null) => at && view.canEdit && !done ? () => void cross(at.id, at.part) : undefined
  const spots = forkSpots(d, view.forks.rows ?? [])
  const split = (key: string) => spots.get(key)?.map((f) => <li key={f.id}><ForkRow fork={f} onOpen={() => view.open({ sheet: 'fork', id: f.id })} /></li>)
  // Saved for the whole day before forks existed.
  const spare = d.planB.filter((i) => !i.fork_id)
  if (!d.entries.length && !spare.length && !spots.size) return <p className="empty">Nothing planned yet.</p>
  const event = (id: string) => view.open({ sheet: 'event', id })
  // Every row opens the event it belongs to, so a landing opens its flight.
  const open = (e: Entry) => {
    if (e.type === 'ride') return onRide(e)
    if (e.type === 'item' && e.ride) return onRide(e.ride)
    if (e.type === 'item' && isTravel(e.item)) return view.open({ sheet: 'travel', item: e.item })
    event(e.type === 'land' ? e.flight.item_id : e.type === 'layover' ? e.to.item_id : e.item.id)
  }
  const ways = waysOn(d, locate)
  // The way to a row: the one saved on its event, or else a guess.
  function wayRow(e: Entry, n: number) {
    const item = e.type === 'item' ? e.item : undefined
    const saved = item && hasLeg(d.entries, n) ? item : undefined
    const guess = ways.get(e.key)
    if (!saved && !guess) return
    const to = String(rowOf(e, d).title)
    const mode = saved ? saved.travel_mode! : guess!.mode
    const from = saved && wayTo(d, e.key).from
    const set = saved ? setMinutes(d, saved) : null
    const minutes = saved ? set ?? wayMinutes(entrance(saved), from, locate) : guess!.minutes
    const target = saved ?? guess!.item
    const row: Row = {
      icon: modeIcon(mode), done: done || Boolean(target && partOf(e) === 'event' && markOf(target.id, 'way')), route: saved ? wayUrl(from, entrance(saved), mode) : guess!.url,
      title: modeName(mode), way: { to: saved?.title ?? (partOf(e) === 'event' ? guess!.item?.title : undefined) ?? to, minutes, typed: saved ? set !== null : guess!.typed, edit: Boolean(target) && view.canEdit },
    }
    return <li className={item?.fork_id ? 'under inplan' : 'under'}>
      <EventRow row={row} onOpen={target && (saved || view.canEdit) ? () => view.open({ sheet: 'travel', to: target, part: partOf(e), from: from || guess?.from }) : undefined} onCross={target && partOf(e) === 'event' ? crosses({ id: target.id, part: 'way' }) : undefined} /></li>
  }
  return (
    <>
      {(d.entries.length > 0 || spots.size > 0) && <ol className="timeline">{d.entries.map((e, n) => {
        // A stay's files belong to all its rows: dropping bags, checking in and checking out.
        const id = 'item' in e ? e.item.id : e.type === 'land' ? e.flight.item_id : ''
        const at = crossOf(e)
        const row: Row = { ...rowOf(e, d), done: done || Boolean(at && markOf(at.id, at.part)), detail: detailOf(e, added), file: hasFile(id, added), priority: view.items.find((i) => i.id === id)?.priority }
        const inplan = e.type === 'item' && e.item.fork_id ? 'inplan' : undefined
        // Travel sits under the event before it, or under the day's name.
        const under = e.type === 'item' && (e.ride || isTravel(e.item))
        if (under && e.ride) Object.assign(row, { ...(e.item.travel_mode ? { title: modeName(e.item.travel_mode) } : {}), way: { to: !e.item.travel_mode ? undefined : e.ride.end === 'to_airport' ? e.ride.flight.from_airport : e.ride.place?.title, minutes: e.item.travel_minutes, edit: view.canEdit }, route: rideUrl(e.ride.flight, e.ride.end, e.ride.place, e.item.travel_mode ?? 'taxi') })
        else if (under) {
          const { from } = wayTo(d, e.key)
          const set = setMinutes(d, e.item)
          Object.assign(row, { way: { minutes: set ?? wayMinutes(e.item, from, locate), typed: set !== null, edit: view.canEdit }, route: wayUrl(from, e.item, e.item.travel_mode!) })
        } else if (e.type === 'item' && !e.flight) row.when = whenOf(e.item)
        const way = wayRow(e, n)
        return <Fragment key={e.key}>
          {way}
          {split(e.key)}
          <li className={[inplan, under && 'under'].filter(Boolean).join(' ') || undefined} data-priority={row.priority ?? undefined}><EventRow row={e.key === now && !row.tone && !row.done ? { ...row, when: row.when && !row.way ? <>Now, {row.when}</> : 'Now', tone: 'good' } : row} onOpen={() => open(e)} onCross={crosses(at)} />
            {e.type === 'item' && <InsideBullets item={e.item} done={row.done} onOpen={() => open(e)} />}</li>
        </Fragment>
      })}{split('')}</ol>}
      {error && <p role="alert" className="error">{error}</p>}
      {spare.length > 0 && <><h4 className="planb">Plan B, if you're tired or it rains</h4>
        <ol className="timeline">{spare.map((i) => <li key={i.id} data-priority={i.priority ?? undefined}><EventRow row={{ ...stopRow(i), when: whenOf(i), priority: i.priority, detail: itemDetail(i, added), file: hasFile(i.id, added) }} onOpen={() => event(i.id)} /><InsideBullets item={i} onOpen={() => event(i.id)} /></li>)}</ol></>}
    </>
  )
}

export function DayHeading({ day, number, view, done, onCross, map }: {
  day: string; number: number; view: TripView; done: boolean; onCross?: () => void; map?: { open: boolean; toggle: () => void }
}) {
  // On a travel day, both places.
  const places = citiesOn(view.cities, day).slice(-2).map((c) => c.name).join(' to ')
  return (
    <header className={done ? 'dayhead done' : 'dayhead'}>
      {onCross ? <CrossOff icon="calendar" done={done} title={longDay(day)} onCross={onCross} /> : <CrossIcon icon="calendar" done={done} />}
      <h3 aria-label={longDay(day)}>{longWeekday(day)}<small>{places || (number > 0 && `Day ${number}`)}</small></h3>
      {map && <button className="mapbutton" aria-expanded={map.open} aria-label={`Map of ${longDay(day)}`} onClick={map.toggle}><Icon name="pin" /><span>Map</span></button>}
    </header>
  )
}
