import { useEffect, useMemo, useRef, useState } from 'react'
import { Badge } from '../Icon'
import { DayMap } from '../maps/DayMap'
import { DayRoute } from '../maps/DayRoute'
import { CityHead } from '../places/CityHead'
import type { Flight, OptionGroup } from '../supabase'
import { longDay, weekdayOf } from '../time'
import { useRows } from '../tools/live'
import { Reorder } from '../tools/Reorder'
import { Boundary } from './Boundary'
import { findGaps } from './gaps'
import { sortDay } from './order'
import { buildSchedule, nowAndNext, type End } from './schedule'
import { DayHeading, ScheduleDay } from './ScheduleDay'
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
  const [whole, setWhole] = useState(true)
  const [picked, setPicked] = useState(view.day)
  const [ride, setRide] = useState<{ flight: Flight; end: End } | null>(null)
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
  const shown = schedule.find((d) => d.day === day)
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
  }, [day, whole])

  // The strip follows along as the whole trip scrolls by.
  const count = days.length
  const { pickDay } = view
  useEffect(() => {
    if (!whole || !list.current) return
    const watch = new IntersectionObserver((seen) => {
      const top = seen.find((s) => s.isIntersecting)?.target as HTMLElement | undefined
      if (top) { setPicked(top.dataset.day!); pickDay(top.dataset.day!) }
    }, { rootMargin: '-25% 0px -74% 0px' })
    list.current.querySelectorAll('.fullday').forEach((el) => watch.observe(el))
    return () => watch.disconnect()
  }, [whole, count, pickDay])

  const go = (d: string) => {
    show(d)
    if (whole) list.current?.querySelector(`[data-day="${d}"]`)?.scrollIntoView({ block: 'start' })
  }
  const add = (d: string) => { show(d); view.open({ sheet: 'item', kind: 'activity' }) }
  const dayProps = (d: string) => ({ view, moment, hints: hints.filter((h) => h.day === d), onRide: setRide, onHint: () => void hidden.reload() })
  const planA = sortDay(items.filter((i) => i.day === day && i.plan === 'A'))
  const places = planA.filter((i) => i.kind !== 'flight' && i.kind !== 'note')

  return (
    <section className="card itinerary">
      <header><Badge name="calendar" /><h2>Itinerary</h2>
        {whole && (moment.now || moment.next) ? <button className="more tonow" onClick={toMoment}>{moment.now ? 'Go to now' : 'Go to next'}</button>
          : <span>{whole ? `${tripDays.length} days` : longDay(day)}</span>}</header>
      <div className="choices" role="group" aria-label="Show">
        <button aria-pressed={whole} onClick={() => setWhole(true)}>Whole trip</button>
        <button aria-pressed={!whole} onClick={() => setWhole(false)}>One day and map</button>
      </div>
      <div className="days" role="group" aria-label="Day" ref={strip}>
        {days.map((d) => <button key={d} aria-pressed={d === day} aria-label={longDay(d)} onClick={() => go(d)}>
          {weekdayOf(d)}<b>{Number(d.slice(8))}</b></button>)}
      </div>
      <div ref={list}>
        {whole
          ? schedule.map((d, n) => <section key={d.day} className="fullday" data-day={d.day}>
            <ScheduleDay day={d} {...dayProps(d.day)} heading={<>
              <CityHead day={d.day} after={days[n - 1]} view={view} />
              <DayHeading day={d} number={tripDays.indexOf(d.day) + 1} view={view} onAdd={() => add(d.day)} /></>} /></section>)
          : shown && <>
            <CityHead day={day} view={view} />
            <ScheduleDay day={shown} {...dayProps(day)} />
            <div className="daymapbox">
              <Boundary key={day} message="The map couldn't load. The route links still work."><DayMap items={places} /></Boundary>
              <DayRoute items={places} />
              <Reorder key={`order-${day}`} day={day} items={planA} view={view} />
            </div></>}
      </div>
      {!whole && canEdit && <footer><button className="more" onClick={() => add(day)}>Add to this day</button></footer>}
      {ride && <RideSheet view={view} {...ride} group={groups.rows?.find((g) => g.flight_item_id === ride.flight.item_id && g.leg === ride.end)}
        onChanged={() => void groups.reload()} onClose={() => setRide(null)} />}
    </section>
  )
}
