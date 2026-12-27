import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { dateRange, dayCount } from './dates'
import { supabase, type Trip } from './supabase'

export function Trips() {
  const navigate = useNavigate()
  const [trips, setTrips] = useState<Trip[]>()
  const [error, setError] = useState('')
  const [start, setStart] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    void supabase.from('trips').select('id, title, start_date, end_date').order('start_date')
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
    <>
      <h1>Your trips</h1>
      {error && <p role="alert" className="error">{error}</p>}
      {trips?.length === 0 && <p className="quiet">No trips yet. Name your first one below.</p>}
      <ul className="trips">
        {trips?.map((t) => (
          <li key={t.id}>
            <Link to={`/trip/${t.id}`}>
              <strong>{t.title}</strong>
              <span>{dateRange(t.start_date, t.end_date)}</span>
              <span className="days">{dayCount(t.start_date, t.end_date)} days</span>
            </Link>
          </li>
        ))}
      </ul>
      <form className="new" onSubmit={(e) => void create(e)}>
        <h2>New trip</h2>
        <label className="wide">Name<input name="title" required maxLength={120} placeholder="Summer road trip" /></label>
        <label>First day<input name="start" type="date" required value={start} onChange={(e) => setStart(e.target.value)} /></label>
        <label>Last day<input name="end" type="date" required min={start} /></label>
        <button className="primary" disabled={saving}>{saving ? 'Creating…' : 'Create trip'}</button>
      </form>
    </>
  )
}
