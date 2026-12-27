import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { Cover } from './Cover'
import { countdown, dayCount, shortDay } from './time'
import { supabase, TRIP_FIELDS, type Trip } from './supabase'

export function Trips() {
  const navigate = useNavigate()
  const [trips, setTrips] = useState<Trip[]>()
  const [error, setError] = useState('')
  const [start, setStart] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    void supabase.from('trips').select(TRIP_FIELDS).order('start_date').overrideTypes<Trip[], { merge: false }>()
      .then(({ data, error }) => {
        if (error) setError("Couldn't load your trips. Reload to try again.")
        else setTrips(data)
      })
  }, [])

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setSaving(true)
    setError('')
    const { data, error } = await supabase.rpc('create_trip', {
      p_title: form.get('title'), p_start: form.get('start'), p_end: form.get('end'),
    })
    setSaving(false)
    if (error) return setError("Couldn't create the trip. Check the name and dates, then try again.")
    void navigate(`/trip/${data as string}`)
  }

  return (
    <main className="home">
      <header>
        <h1>Your trips</h1>
        <button className="plain" onClick={() => void supabase.auth.signOut()}>Sign out</button>
      </header>
      {error && <p role="alert">{error}</p>}
      {trips?.length === 0 && <p>No trips yet. Name your first one below.</p>}
      <ul className="trips">
        {trips?.map((t) => (
          <li key={t.id}><Link to={`/trip/${t.id}`}>
            <Cover />
            <span><strong>{t.title}</strong>
              {shortDay(t.start_date)} to {shortDay(t.end_date)}, {dayCount(t.start_date, t.end_date)} days
              <em>{countdown(t.start_date, t.end_date)}</em></span>
          </Link></li>
        ))}
      </ul>
      <form className="card" onSubmit={(e) => void create(e)}>
        <h2>New trip</h2>
        <fieldset disabled={saving}>
          <label className="wide">Name<input name="title" required maxLength={120} placeholder="Summer road trip" /></label>
          <label>First day<input name="start" type="date" required value={start} onChange={(e) => setStart(e.target.value)} /></label>
          <label>Last day<input name="end" type="date" required min={start} /></label>
        </fieldset>
        <div className="actions"><button className="primary">{saving ? 'Creating…' : 'Create trip'}</button></div>
      </form>
    </main>
  )
}
