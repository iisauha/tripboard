import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { airport } from './airports'
import { Cover } from './Cover'
import { FlightForm } from './FlightForm'
import { Badge, Icon, type IconName } from './Icon'
import { ItemForm } from './ItemForm'
import { People } from './People'
import { clock, clockIn, countdown, dayCount, daysBetween, duration, longDay, shortDay, today, weekdayOf } from './time'
import { supabase, TRIP_FIELDS, type Flight, type Item, type Kind, type Member, type Trip } from './supabase'

type Open = { sheet: 'item'; kind: Kind; item?: Item } | { sheet: 'flight' } | { sheet: 'people' } | null
type Data = { trip: Trip; members: Member[]; items: Item[]; flights: Flight[] }

const FlightCard = ({ f }: { f: Flight }) => (
  <article className="card flightcard">
    <div><span>{airport(f.from_airport)?.city ?? ' '}</span><strong>{f.from_airport}</strong><span>{clockIn(f.departs_at, f.from_time_zone)}</span></div>
    <div className="path"><span>{f.flight_number}</span><i><Icon name="flight" /></i><span>{duration(f.departs_at, f.arrives_at)}</span></div>
    <div><span>{airport(f.to_airport)?.city ?? ' '}</span><strong>{f.to_airport}</strong><span>{clockIn(f.arrives_at, f.to_time_zone)}</span></div>
  </article>
)

export function TripPage({ userId }: { userId: string }) {
  const { id } = useParams()
  const [data, setData] = useState<Data | null>()
  const [failed, setFailed] = useState(false)
  const [picked, setPicked] = useState('')
  const [open, setOpen] = useState<Open>(null)

  const load = useCallback(async () => {
    const [t, m, i, f] = await Promise.all([
      supabase.from('trips').select(TRIP_FIELDS).eq('id', id).maybeSingle<Trip>(),
      supabase.from('trip_members').select('user_id, role, profiles(display_name)').eq('trip_id', id).order('joined_at').overrideTypes<Member[], { merge: false }>(),
      supabase.from('items').select('id, kind, status, title, notes, address, url, day, start_time, plan, cost_per_person, currency')
        .eq('trip_id', id).order('start_time', { nullsFirst: false }).order('position').order('created_at').overrideTypes<Item[], { merge: false }>(),
      supabase.from('flights').select('item_id, flight_number, from_airport, to_airport, departs_at, arrives_at, from_time_zone, to_time_zone')
        .eq('trip_id', id).order('departs_at').overrideTypes<Flight[], { merge: false }>(),
    ])
    if (t.error || m.error || i.error || f.error) return setFailed(true)
    setFailed(false)
    setData(t.data && { trip: t.data, members: m.data, items: i.data, flights: f.data })
  }, [id])

  useEffect(() => {
    void load()
    let timer: number | undefined
    const refresh = () => { window.clearTimeout(timer); timer = window.setTimeout(() => void load(), 250) }
    const channel = supabase.channel(`trip:${id}`)
    for (const table of ['items', 'flights', 'trip_members']) {
      const base = { schema: 'public', table }
      channel.on('postgres_changes', { ...base, event: 'INSERT', filter: `trip_id=eq.${id}` }, refresh)
      channel.on('postgres_changes', { ...base, event: 'UPDATE', filter: `trip_id=eq.${id}` }, refresh)
      channel.on('postgres_changes', { ...base, event: 'DELETE' }, refresh)
    }
    channel.subscribe()
    return () => { window.clearTimeout(timer); void supabase.removeChannel(channel) }
  }, [id, load])

  const days = useMemo(() => data ? daysBetween(data.trip.start_date, data.trip.end_date) : [], [data])

  if (failed && !data) return <main className="plainpage"><p>Couldn't load this trip.</p><button onClick={() => void load()}>Try again</button></main>
  if (data === undefined) return <main className="plainpage"><p>Loading…</p></main>
  if (data === null) return <main className="plainpage"><p>You don't have access to this trip, or it was deleted.</p><Link to="/">See your trips</Link></main>

  const { trip, members, items, flights } = data
  const role = members.find((m) => m.user_id === userId)?.role
  const canEdit = role === 'owner' || role === 'editor'
  const day = days.includes(picked) ? picked : days.includes(today()) ? today() : days[0]!
  const onDay = items.filter((i) => i.day === day)
  const toBook = items.filter((i) => i.status === 'to_book')
  const ideas = items.filter((i) => !i.day && i.status !== 'to_book')
  const now = new Date().toISOString()
  const next = flights.find((f) => f.arrives_at > now)
  const totals = new Map<string, number>()
  for (const i of items) if (i.cost_per_person && i.currency && i.plan === 'A') totals.set(i.currency, (totals.get(i.currency) ?? 0) + Number(i.cost_per_person))
  const close = () => setOpen(null)
  const saved = () => { close(); void load() }

  const row = (i: Item, when: string) => (
    <li key={i.id}><button onClick={() => setOpen({ sheet: 'item', kind: i.kind, item: i })}>
      <Badge name={i.kind} /><span className="name">{i.title}</span><span className="when">{when}</span></button></li>
  )
  const quick: [string, IconName, Open][] = [
    ['Activity', 'plus', { sheet: 'item', kind: 'activity' }], ['Flight', 'flight', { sheet: 'flight' }],
    ['Stay', 'lodging', { sheet: 'item', kind: 'lodging' }], ['People', 'people', { sheet: 'people' }],
  ]

  return (
    <main className="trip">
      <div className="hero">
        <Cover />
        <Link to="/" className="round" aria-label="Back to your trips"><Icon name="close" /></Link>
        <div className="title">
          <h1>{trip.title}</h1>
          <p><strong>{countdown(trip.start_date, trip.end_date)}, {dayCount(trip.start_date, trip.end_date)}-day trip</strong></p>
          <p>{shortDay(trip.start_date)} to {shortDay(trip.end_date)}</p>
        </div>
      </div>
      <nav className="quick" aria-label="Add">
        {quick.filter(([l]) => canEdit || l === 'People').map(([label, icon, to]) => (
          <button key={label} onClick={() => setOpen(to)}><span className="round"><Icon name={icon} /></span>{label}</button>
        ))}
      </nav>
      <div className="cards">
        {next && <FlightCard f={next} />}

        <section className="card">
          <header><Badge name="calendar" /><h2>Itinerary</h2><span>{longDay(day)}</span></header>
          <div className="days" role="group" aria-label="Day">
            {days.map((d) => <button key={d} aria-pressed={d === day} onClick={() => setPicked(d)}>
              {weekdayOf(d)}<b>{Number(d.slice(8))}</b></button>)}
          </div>
          <ul>{onDay.filter((i) => i.plan === 'A').map((i) => row(i, clock(i.start_time)))}</ul>
          {onDay.length === 0 && <p className="empty">Nothing planned for this day yet.</p>}
          {onDay.some((i) => i.plan === 'B') && <><h3>Plan B</h3><ul>{onDay.filter((i) => i.plan === 'B').map((i) => row(i, clock(i.start_time)))}</ul></>}
          {canEdit && <button className="more" onClick={() => setOpen({ sheet: 'item', kind: 'activity' })}>Add to this day</button>}
        </section>

        {toBook.length > 0 && <section className="card">
          <header><Badge name="bell" /><h2>Still to book</h2><span>{toBook.length}</span></header>
          <ul>{toBook.map((i) => row(i, i.day ? shortDay(i.day) : ''))}</ul>
        </section>}

        {ideas.length > 0 && <section className="card">
          <header><Badge name="bulb" /><h2>Ideas</h2></header><ul>{ideas.map((i) => row(i, ''))}</ul>
        </section>}

        {totals.size > 0 && <section className="card">
          <header><Badge name="wallet" /><h2>Planned cost</h2><span>per person</span></header>
          <ul className="totals">{[...totals].map(([c, n]) => <li key={c}><span className="name">{c}</span>
            <b>{n.toLocaleString(undefined, { style: 'currency', currency: c })}</b></li>)}</ul>
        </section>}

        {flights.length > 1 && <section><h2 className="over">All flights</h2>{flights.map((f) => <FlightCard key={f.item_id} f={f} />)}</section>}
      </div>

      {open?.sheet === 'item' && <ItemForm trip={trip} days={days} item={open.item} kind={open.kind} day={day} canEdit={canEdit} onClose={close} onSaved={saved} />}
      {open?.sheet === 'flight' && <FlightForm trip={trip} day={day} onClose={close} onSaved={saved} />}
      {open?.sheet === 'people' && <People tripId={trip.id} members={members} owner={role === 'owner'} onClose={close} />}
    </main>
  )
}
