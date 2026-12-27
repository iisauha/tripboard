import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { supabase, type Item } from '../supabase'
import type { TripView } from '../trip/view'
import { field, nameOf, useSave } from './live'
import './tools.css'

type Booking = {
  id: string; item_id: string; traveler_id: string; visibility: 'shared' | 'private'
  provider: string | null; confirmation_code: string | null; seat: string | null; notes: string | null
}

// Each traveler's booking for one item. Codes are encrypted in the database,
// so they are read and written through functions instead of the table.
export function Bookings({ item, view }: { item: Item; view: TripView }) {
  const { trip, canEdit, userId } = view
  const [rows, setRows] = useState<Booking[] | null>()
  const [editing, setEditing] = useState<Booking | 'new' | null>(null)
  const [shown, setShown] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('trip_reservations', { p_trip: trip.id })
    setRows(error ? null : (data as Booking[]).filter((b) => b.item_id === item.id))
  }, [trip.id, item.id])
  useEffect(() => { void load() }, [load])

  async function copy(b: Booking) {
    try { await navigator.clipboard.writeText(b.confirmation_code!); setCopied(b.id) } catch { setShown(b.id) }
  }

  if (rows === undefined || (!canEdit && !rows?.length)) return null
  return (
    <section className="bookings">
      <h3>Bookings</h3>
      {rows === null && <p className="error">Couldn't load bookings.</p>}
      <ul className="rows">{rows?.map((b) => (
        <li key={b.id} className="booking">
          <span className="name">{nameOf(view, b.traveler_id)}{b.provider && `, ${b.provider}`}
            <small>{[b.visibility === 'private' ? 'Only you' : 'Shared', b.seat && `seat ${b.seat}`].filter(Boolean).join(', ')}</small>
            {b.notes && <small>{b.notes}</small>}</span>
          {b.confirmation_code && (shown === b.id
            ? <button onClick={() => void copy(b)}>{copied === b.id ? 'Copied' : b.confirmation_code}</button>
            : <button onClick={() => { setShown(b.id); setCopied(null) }}>Show code</button>)}
          {canEdit && <button onClick={() => setEditing(b)}>Edit</button>}
        </li>
      ))}</ul>
      {editing ? <BookingForm key={editing === 'new' ? 'new' : editing.id} view={view} item={item} booking={editing === 'new' ? undefined : editing} userId={userId}
        onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); setShown(null); void load() }} />
        : canEdit && rows && <button className="more" onClick={() => setEditing('new')}>Add a booking</button>}
    </section>
  )
}

function BookingForm({ view, item, booking, userId, onCancel, onSaved }: {
  view: TripView; item: Item; booking?: Booking; userId: string; onCancel: () => void; onSaved: () => void
}) {
  const { busy, error, save } = useSave()
  const [traveler, setTraveler] = useState(booking?.traveler_id ?? userId)
  const [confirming, setConfirming] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    if (await save(() => supabase.rpc('save_reservation', {
      p_trip: view.trip.id, p_item: item.id, p_traveler: traveler, p_visibility: traveler === userId ? field(f, 'visibility') : 'shared',
      p_provider: field(f, 'provider') || null, p_confirmation_code: field(f, 'code') || null, p_seat: field(f, 'seat') || null,
      p_notes: field(f, 'notes') || null, p_id: booking?.id ?? null,
    }))) onSaved()
  }
  async function remove() {
    if (!confirming) return setConfirming(true)
    if (await save(() => supabase.from('reservations').delete().eq('id', booking!.id), "Couldn't delete it. Try again.")) onSaved()
  }
  return (
    <form onSubmit={(e) => void submit(e)}>
      <fieldset disabled={busy}>
        <label>Whose<select value={traveler} onChange={(e) => setTraveler(e.target.value)}>
          {view.members.map((m) => <option key={m.user_id} value={m.user_id}>{nameOf(view, m.user_id)}</option>)}</select></label>
        {traveler === userId
          ? <label>Who sees it<select name="visibility" defaultValue={booking?.visibility ?? 'private'}><option value="private">Only me</option><option value="shared">Everyone</option></select></label>
          : <p className="hint">Bookings you add for someone else are shared.</p>}
        <label className="wide">Booked with<input name="provider" maxLength={120} defaultValue={booking?.provider ?? ''} /></label>
        <label>Confirmation code<input name="code" maxLength={60} autoComplete="off" autoCapitalize="characters" spellCheck={false} defaultValue={booking?.confirmation_code ?? ''} /></label>
        <label>Seat or room<input name="seat" maxLength={20} defaultValue={booking?.seat ?? ''} /></label>
        <label className="wide">Notes<textarea name="notes" rows={2} maxLength={2000} defaultValue={booking?.notes ?? ''} /></label>
      </fieldset>
      <p className="hint">Never add passport or card numbers.</p>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="actions">
        <button className="primary" disabled={busy}>Save booking</button><button type="button" onClick={onCancel}>Cancel</button>
        {booking && <button type="button" className="danger" disabled={busy} onClick={() => void remove()}>{confirming ? 'Tap again to delete' : 'Delete'}</button>}
      </div>
    </form>
  )
}
