import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { Cover } from './Cover'
import { Actions, Big, PickDate } from './Form'
import { Icon } from './Icon'
import { splitNames, type City } from './places/cities'
import { addFirstPhoto } from './places/Destinations'
import { Credit } from './places/PlacePhoto'
import { SlideCover, useSlides } from './places/rotation'
import { guessZone } from './places/zones'
import { Sheet } from './Sheet'
import { dayCount, dayRange, today } from './time'
import { supabase, type Trip } from './supabase'

export function Trips() {
  const navigate = useNavigate()
  const [trips, setTrips] = useState<Trip[]>()
  const [covers, setCovers] = useState<Record<string, string>>({})
  const [cities, setCities] = useState<City[]>([])
  const [error, setError] = useState('')
  const [start, setStart] = useState('')
  const [adding, setAdding] = useState(false)
  const [problem, setProblem] = useState('')
  const [saving, setSaving] = useState(false)
  const [places, setPlaces] = useState('')
  const [end, setEnd] = useState('')
  const [showPast, setShowPast] = useState(false)
  const past = trips?.filter((t) => t.end_date < today()).reverse() ?? []
  const next = trips?.filter((t) => t.end_date >= today()) ?? []
  const card = (t: Trip, i: number) => <TripCard key={t.id} trip={t} soon={t === next[0]} cover={covers[t.id]} cities={cities.filter((c) => c.trip_id === t.id)} wait={(i % 4) * 1500} />

  useEffect(() => {
    void supabase.from('trips').select('*').order('start_date').overrideTypes<Trip[], { merge: false }>()
      .then(({ data, error }) => {
        if (error) setError("Couldn't load your trips. Reload to try again.")
        else setTrips(data)
      })
    void supabase.from('trip_covers').select('trip_id, image').overrideTypes<{ trip_id: string; image: string }[], { merge: false }>()
      .then(({ data }) => setCovers(Object.fromEntries((data ?? []).map((c) => [c.trip_id, c.image]))))
    void supabase.from('trip_cities').select('*').overrideTypes<City[], { merge: false }>().then(({ data }) => setCities(data ?? []))
  }, [])

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const names = splitNames(places)
    if (!names.length) return setProblem('Type at least one place.')
    if (!start || !end) return setProblem('Pick the first and last day.')
    if (end < start) return setProblem('The last day is before the first.')
    setSaving(true)
    setProblem('')
    const { data, error } = await supabase.rpc('create_trip', {
      p_title: listed(names).slice(0, 120), p_start: start, p_end: end,
    })
    if (error) { setSaving(false); return setProblem("Couldn't create the trip. Check the dates, then try again.") }
    // With one place, it lasts the whole trip. With several, only they know the dates.
    const dates = names.length === 1 ? { arrive_on: start, leave_on: end } : {}
    const rows = names.map((name, position) => ({ id: crypto.randomUUID(), trip_id: data as string, name, position, time_zone: guessZone(name), ...dates }))
    if (rows.length) {
      // The trip exists either way, and destinations can be added on its page.
      const added = await supabase.from('trip_cities').insert(rows)
      if (!added.error) void (async () => { for (const r of rows) await addFirstPhoto(r.id, r.name, r.time_zone) })()
    }
    void navigate(`/trip/${data as string}`)
  }

  return (
    <main className="home">
      <header>
        <h1>Your trips</h1>
        <button className="round newtrip" aria-label="New trip" onClick={() => setAdding(true)}><Icon name="plus" /></button>
      </header>
      {error && <p role="alert">{error}</p>}
      {!trips && !error && <ul className="trips" aria-hidden="true"><li className="blank" /><li className="blank" /></ul>}
      {trips?.length === 0 && <section className="welcome">
        <Cover />
        <h2>Where to first?</h2>
        <button className="light" onClick={() => setAdding(true)}><Icon name="plus" />Plan a trip</button>
      </section>}
      {next.length > 0 && <ul className="trips">{next.map(card)}</ul>}
      {past.length > 0 && <section className="card pasttrips">
        <button aria-expanded={showPast} onClick={() => setShowPast(!showPast)}><span className="plainicon"><Icon name="calendar" /></span>
          <span className="name">Past trips</span><span className="when">{past.length}</span><Icon name="down" /></button></section>}
      {showPast && <ul className="trips">{past.map(card)}</ul>}
      <button className="plain signout" onClick={() => void supabase.auth.signOut()}>Sign out</button>
      {adding && <Sheet title="New trip" onClose={() => setAdding(false)}>
        <form noValidate onSubmit={(e) => void create(e)}>
          <fieldset disabled={saving} className="stack">
            <Big label="Where to" icon="pin" placeholder="Where to? Lisbon, Porto" maxLength={500} value={places} onChange={(e) => setPlaces(e.target.value)} />
            <PickDate label="First day" value={start} onChange={setStart} />
            <PickDate label="Last day" value={end} min={start} onChange={setEnd} />
          </fieldset>
          {problem && <p role="alert" className="error">{problem}</p>}
          <Actions><button className="primary" disabled={saving}>{saving ? 'Creating…' : 'Create trip'}</button></Actions>
        </form>
      </Sheet>}
    </main>
  )
}

// "Rome", "Rome and Oslo", "Rome, Oslo and Bergen".
const listed = (names: string[]) => (names.length < 2 ? names.join() : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

// The next trip counts down. The others show only their dates.
function when(t: Trip, soon: boolean) {
  const dates = dayRange(t.start_date, t.end_date)
  const now = today()
  if (!soon) return dates
  if (now >= t.start_date) return `Day ${dayCount(t.start_date, now)}, ${dates}`
  const days = dayCount(now, t.start_date) - 1
  return `${days === 1 ? 'Tomorrow' : `In ${days} days`}, ${dates}`
}

function TripCard({ trip: t, soon, cover, cities, wait }: { trip: Trip; soon: boolean; cover?: string; cities: City[]; wait: number }) {
  const slides = useSlides(cities, !cover, wait)
  return (
    <li><Link to={`/trip/${t.id}`}>
      {cover ? <Cover image={cover} /> : <SlideCover slides={slides} name={t.title} />}
      <span><strong>{t.title}</strong><span>{when(t, soon)}</span></span>
    </Link>{!cover && <Credit city={slides.now} named={cities.length > 1} />}</li>
  )
}
