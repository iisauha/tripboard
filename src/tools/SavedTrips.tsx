import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { countdown, shortDay } from '../time'
import { savedTrips, type Saved } from './offline'
import './tools.css'

// The home page when there is no connection.
export function SavedTrips({ onSignIn }: { onSignIn?: () => void }) {
  const [copies, setCopies] = useState<Saved[]>()
  useEffect(() => { void savedTrips().then(setCopies) }, [])
  return (
    <main className="home">
      <header><h1>Saved trips</h1>{onSignIn && <button className="plain" onClick={onSignIn}>Sign in</button>}</header>
      <p>You're offline or signed out, so these are the copies on this device. You can read them, not change them.</p>
      {copies?.length === 0 && <p>No trips are saved here. When you're back online, open a trip and choose "Keep on this device for offline".</p>}
      <section className="card"><ul className="rows">{copies?.map(({ id, data: { trip } }) => (
        <li key={id}><Link className="savedlink" to={`/trip/${id}`}><b>{trip.title}</b>
          <small>{countdown(trip.start_date, trip.end_date)}, {shortDay(trip.start_date)} to {shortDay(trip.end_date)}</small></Link></li>))}</ul></section>
    </main>
  )
}
