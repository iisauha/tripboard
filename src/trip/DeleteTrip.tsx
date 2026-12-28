import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { supabase, type Trip } from '../supabase'
import { forgetTrip } from '../tools/offline'

// For the owner only. The server checks that again.
export function DeleteTrip({ trip, onKeep }: { trip: Trip; onKeep: () => void }) {
  const navigate = useNavigate()
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const matches = typed.trim().toLowerCase() === trip.title.trim().toLowerCase()

  async function remove(e: FormEvent) {
    e.preventDefault()
    if (!matches) return
    setBusy(true)
    setError('')
    const { data, error } = await supabase.functions.invoke<{ deleted?: boolean }>('delete-trip', { body: { trip: trip.id } })
    if (error || !data?.deleted) {
      setBusy(false)
      return setError("Couldn't finish deleting the trip. Some files may already be gone. Try again.")
    }
    await forgetTrip(trip.id)
    void navigate('/', { replace: true })
  }

  return (
    <form className="confirm" onSubmit={(e) => void remove(e)}>
      <p className="lead">This erases it for everyone on the trip: the itinerary, bookings, costs, lists, journal and uploaded files, including other people's private ones. It can't be undone.</p>
      <label>Type "{trip.title}" to confirm<input value={typed} autoComplete="off" disabled={busy} onChange={(e) => setTyped(e.target.value)} /></label>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="actions">
        <button className="danger" disabled={!matches || busy}>{busy ? 'Deleting…' : 'Delete for everyone'}</button>
        <button type="button" disabled={busy} onClick={onKeep}>Keep the trip</button>
      </div>
    </form>
  )
}
