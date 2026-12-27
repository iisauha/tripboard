import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { Cover, Flags } from './Cover'
import { Icon } from './Icon'
import { route, splitNames, type City } from './places/cities'
import { addFirstPhoto } from './places/Destinations'
import { Credit } from './places/PlacePhoto'
import { SlideCover, useSlides } from './places/rotation'
import { guessZone } from './places/zones'
import { Sheet } from './Sheet'
import { countdown, dayCount, shortDay } from './time'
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
    const form = new FormData(e.currentTarget)
    setSaving(true)
    setProblem('')
    const { data, error } = await supabase.rpc('create_trip', {
      p_title: form.get('title'), p_start: form.get('start'), p_end: form.get('end'),
    })
    if (error) { setSaving(false); return setProblem("Couldn't create the trip. Check the name and dates, then try again.") }
    // With one place, it lasts the whole trip. With several, only they know the dates.
    const names = splitNames(String(form.get('places') ?? ''))
    const dates = names.length === 1 ? { arrive_on: form.get('start'), leave_on: form.get('end') } : {}
    const rows = names.map((name, position) => ({ id: crypto.randomUUID(), trip_id: data as string, name, position, time_zone: guessZone(name), ...dates }))
    if (rows.length) {
      // The trip exists either way, and destinations can be added on its page.
      const added = await supabase.from('trip_cities').insert(rows)
      if (!added.error) void (async () => { for (const r of rows) await addFirstPhoto(r.id, r.name) })()
    }
    void navigate(`/trip/${data as string}`)
  }

  return (
    <main className="home">
      <header>
        <h1>Your trips</h1>
        <button className="plain" onClick={() => void supabase.auth.signOut()}>Sign out</button>
      </header>
      {error && <p role="alert">{error}</p>}
      {!trips && !error && <ul className="trips" aria-hidden="true"><li className="blank" /><li className="blank" /></ul>}
      {trips?.length === 0 && <section className="welcome">
        <Cover />
        <h2>Where to first?</h2>
        <p>Name a trip and pick its dates. You can invite people once it exists.</p>
      </section>}
      <ul className="trips">
        {trips?.map((t, i) => <TripCard key={t.id} trip={t} cover={covers[t.id]} cities={cities.filter((c) => c.trip_id === t.id)} wait={(i % 4) * 1500} />)}
      </ul>
      {trips && <button className="primary light" onClick={() => setAdding(true)}><Icon name="plus" />New trip</button>}
      {adding && <Sheet title="New trip" onClose={() => setAdding(false)}>
        <form onSubmit={(e) => void create(e)}>
          <fieldset disabled={saving}>
            <label className="wide">Name<input name="title" required maxLength={120} placeholder="Summer road trip" /></label>
            <label className="wide">Where to?<input name="places" maxLength={500} placeholder="Barcelona, Madrid, Lisbon" /></label>
            <label>First day<input name="start" type="date" required value={start} onChange={(e) => setStart(e.target.value)} /></label>
            <label>Last day<input name="end" type="date" required min={start} /></label>
          </fieldset>
          {problem && <p role="alert" className="error">{problem}</p>}
          <div className="actions"><button className="primary" disabled={saving}>{saving ? 'Creating…' : 'Create trip'}</button></div>
        </form>
      </Sheet>}
    </main>
  )
}

function TripCard({ trip: t, cover, cities, wait }: { trip: Trip; cover?: string; cities: City[]; wait: number }) {
  const slides = useSlides(cities, !cover, wait)
  return (
    <li><Link to={`/trip/${t.id}`}>
      {cover ? <Cover image={cover} /> : <SlideCover slides={slides} name={t.title} />}
      <span>
        <Flags countries={t.countries ?? []} />
        <strong>{t.title}</strong>
        {cities.length > 0 && <span className="route">{route(cities).join(', ')}</span>}
        <b>{countdown(t.start_date, t.end_date)} • {dayCount(t.start_date, t.end_date)}-day trip</b>
        {shortDay(t.start_date)} → {shortDay(t.end_date)}
      </span>
    </Link>{!cover && <Credit city={slides.now} named={cities.length > 1} />}</li>
  )
}
