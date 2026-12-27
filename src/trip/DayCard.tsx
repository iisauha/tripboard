import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Badge, Icon } from '../Icon'
import { DayMap } from '../maps/DayMap'
import { DayRoute } from '../maps/DayRoute'
import { routeStops } from '../maps/routes'
import type { Flight, OptionGroup } from '../supabase'
import { Sheet } from '../Sheet'
import { longDay, shortDay, weekdayOf } from '../time'
import { useRows } from '../tools/live'
import { Reorder } from '../tools/Reorder'
import { isBackup } from './backups'
import { Boundary } from './Boundary'
import { EventSheet } from './EventSheet'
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
  const hidden = useRows<{ hint: string }>(trip.id, 'hidden_hints', 'hint', 'hint')
  // One map at a time, since each is heavy on a phone.
  const [mapOf, setMapOf] = useState<string | null>(null)
  const [picked, setPicked] = useState(view.day)
  const [ride, setRide] = useState<{ flight: Flight; end: End } | null>(null)
  // Sheets over the itinerary. Each closes by itself once what it shows is gone.
  const [eventId, setEventId] = useState<string | null>(null)
  const [hintDay, setHintDay] = useState<string | null>(null)
  const [booking, setBooking] = useState(false)
  const strip = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const landed = useRef(false)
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
  const day = days.includes(picked) ? picked : view.day
  const show = (d: string) => { setPicked(d); view.pickDay(d) }

  const toMoment = () => (list.current?.querySelector('[data-moment=now]') ?? list.current?.querySelector('[data-moment=next]'))?.scrollIntoView({ block: 'start' })
  // While traveling, open on what's happening. Once, and never against someone already scrolling.
  const ready = Boolean((groups.rows || groups.failed) && (hidden.rows || hidden.failed) && (moment.now || moment.next))
  useEffect(() => {
    if (landed.current || !ready || !list.current?.offsetParent) return
    landed.current = true
    if (window.scrollY < 10 && (list.current.closest('.cards')?.scrollTop ?? 0) < 10) toMoment()
  }, [ready])

  // Keep the chosen day in sight without moving the page itself.
  useEffect(() => {
    const chosen = strip.current?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (chosen && strip.current) strip.current.scrollLeft = chosen.offsetLeft - (strip.current.clientWidth - chosen.offsetWidth) / 2
  }, [day])

  // The strip follows along as the whole trip scrolls by.
  const count = days.length
  const { pickDay } = view
  useEffect(() => {
    if (!list.current) return
    const watch = new IntersectionObserver((seen) => {
      const top = seen.find((s) => s.isIntersecting)?.target as HTMLElement | undefined
      if (top) { setPicked(top.dataset.day!); pickDay(top.dataset.day!) }
    }, { rootMargin: '-25% 0px -74% 0px' })
    list.current.querySelectorAll('.fullday').forEach((el) => watch.observe(el))
    return () => watch.disconnect()
  }, [count, pickDay])

  const toDay = (d: string) => list.current?.querySelector(`[data-day="${d}"]`)?.scrollIntoView({ block: 'start' })
  // An open map goes above that day's stops. Closing another one first moves the page, so find the day again.
  useLayoutEffect(() => { if (mapOf) toDay(mapOf) }, [mapOf])

  const add = (d: string) => { show(d); view.open({ sheet: 'item', kind: 'activity' }) }
  const loose = items.find((i) => i.id === eventId)
  const event = eventId ? findEvent(schedule, eventId) ?? (loose && { item: loose, way: {} }) : undefined
  const dayHints = hints.filter((h) => h.day === hintDay)
  const toBook = [...days, null].flatMap((d) => items.filter((i) => i.day === d && i.status === 'to_book' && !isBackup(i)))
  return (
    <section className="card itinerary">
      <header><Badge name="calendar" /><h2>Itinerary</h2>
        <div className="headlinks">
          {toBook.length > 0 && <button className="more" onClick={() => setBooking(true)}>{toBook.length} to book</button>}
          {(moment.now || moment.next) && <button className="more" onClick={toMoment}>{moment.now ? 'Go to now' : 'Go to next'}</button>}
        </div></header>
      <div className="days" role="group" aria-label="Day" ref={strip}>
        {days.map((d) => <button key={d} aria-pressed={d === day} aria-label={longDay(d)} onClick={() => { show(d); toDay(d) }}>
          {weekdayOf(d)}<b>{Number(d.slice(8))}</b></button>)}
      </div>
      <div ref={list}>
        {schedule.map((d) => {
          const planA = sortDay(items.filter((i) => i.day === d.day && i.plan === 'A'))
          const places = planA.filter((i) => i.kind !== 'flight' && i.kind !== 'note')
          const open = mapOf === d.day
          const checks = hints.filter((h) => h.day === d.day).length
          return <section key={d.day} className="fullday" data-day={d.day}>
            <DayHeading day={d.day} number={tripDays.indexOf(d.day) + 1} view={view} onAdd={() => add(d.day)}
              map={routeStops(places).length ? { open, toggle: () => setMapOf(open ? null : d.day) } : undefined} />
            {open && <div className="daymapbox">
              <Boundary message="The map couldn't load. The route links still work."><DayMap items={places} /></Boundary>
              <DayRoute items={places} />
              <Reorder day={d.day} items={planA} view={view} />
            </div>}
            <ScheduleDay day={d} items={items} moment={moment} onRide={setRide} onEvent={setEventId} />
            {checks > 0 && <button className="checks" aria-label={`Easy to forget on ${longDay(d.day)}, ${checks}`} onClick={() => setHintDay(d.day)}>
              <Icon name="bulb" />{checks} easy to forget</button>}
          </section>
        })}
      </div>
      {booking && toBook.length > 0 && <Sheet title="Still to book" onClose={() => setBooking(false)}>
        <ul className="rows">{toBook.map((i) => <li key={i.id}><EventRow row={{ ...stopRow(i, {}), status: null, when: i.day ? shortDay(i.day) : 'No day yet' }} onOpen={() => setEventId(i.id)} /></li>)}</ul></Sheet>}
      {hintDay && dayHints.length > 0 && <HintSheet day={hintDay} hints={dayHints} view={view} onRide={setRide} onDone={() => void hidden.reload()} onClose={() => setHintDay(null)} />}
      {event && <EventSheet event={event} view={view} onRide={setRide} onSwapped={(now) => { setEventId(now.id); void groups.reload() }} onClose={() => setEventId(null)} />}
      {ride && <RideSheet view={view} {...ride} group={groups.rows?.find((g) => g.flight_item_id === ride.flight.item_id && g.leg === ride.end)}
        onChanged={() => void groups.reload()} onClose={() => setRide(null)} />}
    </section>
  )
}
