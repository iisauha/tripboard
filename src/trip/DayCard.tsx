import { useEffect, useMemo, useRef, useState } from 'react'
import { Badge, Icon } from '../Icon'
import { DayMap } from '../maps/DayMap'
import { DayRoute } from '../maps/DayRoute'
import { routeStops } from '../maps/routes'
import type { Flight, OptionGroup } from '../supabase'
import { Sheet } from '../Sheet'
import { longDay, longWeekday, shortDay, today } from '../time'
import { useRows } from '../tools/live'
import { Reorder } from '../tools/Reorder'
import { isBackup } from './backups'
import { Boundary } from './Boundary'
import { DayPages, type Pager } from './DayPages'
import { EventSheet } from './EventSheet'
import { ForkSheet } from './Fork'
import type { Fork } from './forks'
import { findGaps } from './gaps'
import { sortDay } from './order'
import { buildSchedule, findEvent, nowAndNext, type End } from './schedule'
import { DayHeading, HintSheet, ScheduleDay, stopRow } from './ScheduleDay'
import { EventRow } from './Timeline'
import { RideSheet } from './Transfers'
import type { TripView } from './view'

// The time, looked at again every minute.
function useNow() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const timer = window.setInterval(tick, 60_000)
    document.addEventListener('visibilitychange', tick)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', tick) }
  }, [])
  return now
}

export function DayCard({ view }: { view: TripView }) {
  const { trip, items, flights, cities, days: tripDays, canEdit } = view
  const groups = useRows<OptionGroup>(trip.id, 'option_groups', '*', 'title')
  const forks = useRows<Fork>(trip.id, 'forks', '*', 'created_at')
  const hidden = useRows<{ hint: string }>(trip.id, 'hidden_hints', 'hint', 'hint')
  // One map at a time, since each is heavy on a phone.
  const [mapOf, setMapOf] = useState<string | null>(null)
  const [picked, setPicked] = useState('')
  const [ride, setRide] = useState<{ flight: Flight; end: End } | null>(null)
  // Sheets over the itinerary. Each closes by itself once what it shows is gone.
  const [eventId, setEventId] = useState<string | null>(null)
  const [forkId, setForkId] = useState<string | null>(null)
  const [hintDay, setHintDay] = useState<string | null>(null)
  const [booking, setBooking] = useState(false)
  const pager = useRef<Pager>(null)
  const now = useNow()

  const schedule = useMemo(() => buildSchedule({
    days: tripDays, items, flights, groups: groups.rows, cities, canEdit: canEdit && Boolean(groups.rows),
  }), [tripDays, items, flights, groups.rows, cities, canEdit])
  // Waits for the dismissed ones, so they don't flash up first.
  const hints = useMemo(() => {
    if (!canEdit || !hidden.rows || !groups.rows) return []
    const gone = new Set(hidden.rows.map((h) => h.hint))
    return findGaps({ days: schedule, tripDays, items, flights, groups: groups.rows }).filter((h) => !gone.has(h.id))
  }, [schedule, tripDays, items, flights, groups.rows, hidden.rows, canEdit])
  const moment = useMemo(() => nowAndNext(schedule, now), [schedule, now])

  const days = schedule.map((d) => d.day)
  // Opens on today during the trip, otherwise on the first day.
  const day = days.includes(picked) ? picked : days.includes(today()) ? today() : days[0] ?? ''
  const show = (d: string) => { setPicked(d); view.pickDay(d) }
  const at = moment.now ?? moment.next
  const toMoment = () => pager.current?.go(schedule.find((d) => d.entries.some((e) => e.key === at))!.day, moment.now ? 'now' : 'next')

  const add = (d: string) => { show(d); view.open({ sheet: 'add' }) }
  const openEvent = (id: string) => {
    const to = findEvent(schedule, id)?.ride
    if (to) setRide(to)
    else setEventId(id)
  }
  const loose = items.find((i) => i.id === eventId)
  const event = eventId ? findEvent(schedule, eventId) ?? (loose && { item: loose, way: {} }) : undefined
  const fork = forks.rows?.find((f) => f.id === forkId)
  const dayHints = hints.filter((h) => h.day === hintDay)
  const toBook = [...days, null].flatMap((d) => items.filter((i) => i.day === d && i.status === 'to_book' && !isBackup(i)))
  return (
    <section className="card itinerary">
      <header><Badge name="calendar" /><h2>Itinerary</h2>
        <div className="headlinks">
          {toBook.length > 0 && <button className="more" onClick={() => setBooking(true)}>{toBook.length} to book</button>}
          {at && <button className="more" onClick={toMoment}>{moment.now ? 'Go to now' : 'Go to next'}</button>}
        </div></header>
      <DayPages ref={pager} days={days} day={day} onDay={show}>{(id) => {
        const d = schedule.find((x) => x.day === id)!
        const planA = sortDay(items.filter((i) => i.day === id && i.plan === 'A'))
        const places = planA.filter((i) => i.kind !== 'flight' && i.kind !== 'note')
        const open = mapOf === id
        const checks = hints.filter((h) => h.day === id).length
        return <>
          <DayHeading day={id} number={tripDays.indexOf(id) + 1} view={view}
            map={routeStops(places).length ? { open, toggle: () => { setMapOf(open ? null : id); pager.current?.toTop() } } : undefined} />
          {open && <div className="daymapbox">
            <Boundary message="The map couldn't load. The route links still work."><DayMap items={places} /></Boundary>
            <DayRoute items={places} />
            <Reorder day={id} items={planA} view={view} />
          </div>}
          <ScheduleDay day={d} items={items} forks={forks.rows ?? []} onFork={setForkId} moment={moment} onRide={setRide} onEvent={setEventId} />
          {canEdit && tripDays.includes(id) && <button className="addtoday" aria-label={`Add to ${longDay(id)}`} onClick={() => add(id)}>
            <span className="badge"><Icon name="plus" /></span>Add to {longWeekday(id)}</button>}
          {checks > 0 && <button className="checks" aria-label={`Easy to forget on ${longDay(id)}, ${checks}`} onClick={() => setHintDay(id)}>
            <Icon name="bulb" />{checks} easy to forget</button>}
        </>
      }}</DayPages>
      {booking && toBook.length > 0 && <Sheet title="Still to book" onClose={() => setBooking(false)}>
        <ul className="rows">{toBook.map((i) => <li key={i.id}><EventRow row={{ ...stopRow(i, {}), status: null, when: i.day ? shortDay(i.day) : 'No day yet' }} onOpen={() => openEvent(i.id)} /></li>)}</ul></Sheet>}
      {hintDay && dayHints.length > 0 && <HintSheet day={hintDay} hints={dayHints} view={view} onRide={setRide} onDone={() => void hidden.reload()} onClose={() => setHintDay(null)} />}
      {fork && <ForkSheet key={fork.id} fork={fork} view={view} onEvent={setEventId} onChanged={() => void forks.reload()} onClose={() => setForkId(null)} />}
      {event && <EventSheet event={event} view={view} onFork={(id) => { setEventId(null); void forks.reload(); setForkId(id) }} onSwapped={(now) => { setEventId(now.id); void groups.reload() }} onClose={() => setEventId(null)} />}
      {ride && <RideSheet view={view} {...ride} group={groups.rows?.find((g) => g.flight_item_id === ride.flight.item_id && g.leg === ride.end)}
        onChanged={groups.reload} onClose={() => setRide(null)} />}
    </section>
  )
}
