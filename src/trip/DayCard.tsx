import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../Icon'
import { DayMap } from '../maps/DayMap'
import { useSpots, type Placed } from '../maps/useSpots'
import { hasPosition, placeText } from '../maps/routes'
import { dayRoute, type DayStop } from '../maps/dayRoute.ts'
import { RouteRow } from '../maps/RouteRow'
import { supabase, type Flight, type OptionGroup } from '../supabase'
import { longDay, longWeekday, today } from '../time'
import { useRows } from '../tools/live'
import { Reorder } from '../tools/Reorder'
import { Boundary } from './Boundary'
import { useCrossDays } from './crossDays'
import { useDayEnds } from './dayEnds'
import { findAlarms, type Alarm } from './alarm'
import { DayExtras } from './DayExtras'
import { DayPages, type Pager } from './DayPages'
import { findGaps } from './gaps'
import { sortDay } from './order'
import { buildSchedule, isRide, isTravel, nowAndNext, type End } from './schedule'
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
  const alarms = useRows<Alarm>(trip.id, 'alarms', 'day, minutes_before', 'day')
  const hidden = useRows<{ hint: string }>(trip.id, 'hidden_hints', 'hint', 'hint')
  // One map at a time, since each is heavy on a phone.
  const [mapOf, setMapOf] = useState<string | null>(null)
  const [picked, setPicked] = useState('')
  const [ride, setRide] = useState<{ flight: Flight; end: End } | null>(null)
  const pager = useRef<Pager>(null)
  const now = useNow()
  const crossing = useCrossDays(view)
  const ends = useDayEnds(view)

  // A ride or a backup was picked somewhere else, so its group changed too.
  const { rows, reload } = groups
  const behind = Boolean(rows) && items.some((i) => i.day && i.option_group_id && !rows!.some((g) => g.id === i.option_group_id && (!isRide(i) || g.chosen_item_id === i.id)))
  useEffect(() => { if (behind) void reload() }, [behind, items, reload])

  const schedule = useMemo(() => buildSchedule({
    days: tripDays, items, flights, groups: rows, cities, canEdit: canEdit && Boolean(rows),
  }), [tripDays, items, flights, rows, cities, canEdit])
  // Waits for the dismissed ones, so they don't flash up first.
  const hints = useMemo(() => {
    if (!canEdit || !hidden.rows || !rows) return []
    const gone = new Set(hidden.rows.map((h) => h.hint))
    const all = { days: schedule, tripDays, items, flights, groups: rows }
    // Without the saved wake-up times, no alarm is better than a wrong one.
    return [...(alarms.rows ? findAlarms({ ...all, alarms: alarms.rows }) : []), ...findGaps(all)].filter((h) => !gone.has(h.id))
  }, [schedule, tripDays, items, flights, rows, hidden.rows, alarms.rows, canEdit])
  const moment = useMemo(() => nowAndNext(schedule, now), [schedule, now])

  const days = schedule.map((d) => d.day)
  // Opens on today during the trip, otherwise on the first day.
  const day = days.includes(picked) ? picked : days.includes(today()) ? today() : days[0] ?? ''
  // Only fills in what is still missing. An event renamed or moved in the meantime no longer
  // matches, so it is left alone. If saving fails, the map just looks again next time.
  async function savePlaces(placed: Placed) {
    await Promise.allSettled(placed.map(({ stop, spot }) => stop.inside
      ? supabase.from('item_places').update(spot).eq('id', stop.inside).eq('address', stop.address ?? '').is('lat', null)
      : supabase.from('items').update(spot).eq('trip_id', trip.id)
        .eq('title', stop.title).eq('address', stop.address ?? '').is('lat', null)))
    void view.reload()
  }
  // Puts every event at this address on the map by hand. Nothing when no event holds the place.
  function handPlace(stop: DayStop) {
    const { inside } = stop
    if (inside) return async (spot: { lat: number; lng: number }) => {
      const { data, error } = await supabase.from('item_places').update(spot).eq('id', inside).select('id')
      if (error || !data.length) return false
      await view.reload()
      return true
    }
    const text = placeText(stop)
    const ids = items.filter((i) => !hasPosition(i) && i.address && placeText(i) === text).map((i) => i.id)
    if (!ids.length) return undefined
    return async (spot: { lat: number; lng: number }) => {
      const { data, error } = await supabase.from('items').update(spot).eq('trip_id', trip.id).in('id', ids).select('id')
      if (error || !data.length) return false
      await view.reload()
      return true
    }
  }
  const openDay = schedule.find((d) => d.day === day)
  useSpots(useMemo(() => (openDay ? dayRoute(openDay).stops : []), [openDay]), canEdit && !mapOf, (placed) => void savePlaces(placed))
  const show = (d: string) => { setPicked(d); view.pickDay(d) }
  return <>
    <section className="card itinerary" aria-label="Itinerary">
      <DayPages ref={pager} days={days} day={day} onDay={show} isDone={crossing.isDone}>{(id) => {
        const d = schedule.find((x) => x.day === id)!
        const planA = sortDay(items.filter((i) => i.day === id && i.plan === 'A' && !isTravel(i)))
        const route = dayRoute(d, ends.of(id))
        const open = mapOf === id
        return <>
          <DayHeading day={id} number={tripDays.indexOf(id) + 1} view={view}
            done={crossing.isDone(id)} onCross={crossing.cross && (() => void crossing.cross!(id))}
            map={route.stops.some((s) => !s.airport) ? { open, toggle: () => { setMapOf(open ? null : id); pager.current?.toTop() } } : undefined} />
          {open && <div className="daymapbox">
            <Boundary message="The map couldn't load. The day's route still works."><DayMap stops={route.stops} onFound={canEdit ? savePlaces : undefined} handPlace={canEdit ? handPlace : undefined} /></Boundary>
            <Reorder day={id} items={planA} view={view} />
          </div>}
          {crossing.errorOn(id) && <p role="alert" className="error">{crossing.errorOn(id)}</p>}
          <ScheduleDay day={d} done={crossing.isDone(id)} now={moment.now} view={view} onRide={setRide} />
          {canEdit && tripDays.includes(id) && <button className="addtoday" aria-label={`Add to ${longDay(id)}`} onClick={() => { show(id); view.open({ sheet: 'add' }) }}>
            <span className="badge"><Icon name="plus" /></span>Add to {longWeekday(id)}</button>}
          <RouteRow route={route} error={ends.error} onPick={(e) => void ends.pick(id, e)} />
        </>
      }}</DayPages>
    </section>
    <DayExtras view={view} day={day} days={days} hints={hints.filter((h) => h.day === day)} groups={rows ?? []} onRide={setRide} onHidden={() => void hidden.reload()} onAlarm={alarms.reload} onGroups={() => void reload()} />
    {ride && <RideSheet view={view} {...ride} group={rows?.find((g) => g.flight_item_id === ride.flight.item_id && g.leg === ride.end)}
      onChanged={reload} onClose={() => setRide(null)} />}
  </>
}
