import { useState, type FormEvent } from 'react'
import { allCountries, countryName, Cover } from '../Cover'
import { coverCity } from '../places/cities'
import { Icon } from '../Icon'
import { Sheet } from '../Sheet'
import { supabase } from '../supabase'
import { today } from '../time'
import { DeleteTrip } from './DeleteTrip'
import { shrinkPhoto } from './photo'
import type { TripView } from './view'

export function EditTrip({ view, onClose, onSaved }: { view: TripView; onClose: () => void; onSaved: () => void }) {
  const { trip, items } = view
  const [cover, setCover] = useState(view.cover)
  const [countries, setCountries] = useState(trip.countries ?? [])
  const [start, setStart] = useState(trip.start_date)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function choosePhoto(file: File | undefined) {
    if (!file) return
    setError('')
    try { setCover(await shrinkPhoto(file)) } catch { setError("That file couldn't be opened as a photo. Try a JPEG or PNG.") }
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const get = (k: string) => String(f.get(k) ?? '').trim()
    const [start_date, end_date] = [get('start'), get('end')]
    // Flights may fall outside the trip, such as leaving the night before. So may what was
    // already outside, such as the ride to that flight.
    const outside = items.filter((i) => i.day && i.kind !== 'flight' && (i.day < start_date || i.day > end_date)
      && i.day >= trip.start_date && i.day <= trip.end_date).length
    if (outside) return setError(`${outside === 1 ? '1 plan falls' : `${outside} plans fall`} outside these dates. Move or delete ${outside === 1 ? 'it' : 'them'} first.`)
    setBusy(true)
    setError('')
    const covers = supabase.from('trip_covers')
    const results = await Promise.all([
      supabase.from('trips').update({
        title: get('title'), start_date, end_date, home_currency: get('currency').toUpperCase(), countries,
      }).eq('id', trip.id),
      cover === view.cover ? { error: null }
        : cover ? covers.upsert({ trip_id: trip.id, image: cover }) : covers.delete().eq('trip_id', trip.id),
    ])
    setBusy(false)
    if (results.some((r) => r.error)) return setError("Couldn't save everything. Check your connection, then try again.")
    onSaved()
  }

  return (
    <Sheet title="Edit trip" onClose={onClose}>
      <form onSubmit={(e) => void save(e)}>
        <fieldset disabled={busy}>
          <div className="wide coverpick">
            <Cover image={cover} city={coverCity(view.cities, today())} name={trip.title} />
            <label className="filebutton"><Icon name="photo" />{cover ? 'Change photo' : 'Add a cover photo'}
              <input type="file" accept="image/*" onChange={(e) => void choosePhoto(e.target.files?.[0])} /></label>
            {cover && <button type="button" onClick={() => setCover(null)}>Remove</button>}
          </div>
          <label className="wide">Name<input name="title" required maxLength={120} defaultValue={trip.title} /></label>
          <button type="button" className="wide" onClick={() => view.open({ sheet: 'places' })}><Icon name="pin" />{view.cities.length ? 'Edit destinations' : 'Add destinations'}</button>
          <label>First day<input name="start" type="date" required value={start} onChange={(e) => setStart(e.target.value)} /></label>
          <label>Last day<input name="end" type="date" required min={start} defaultValue={trip.end_date} /></label>
          <label>Main currency<input name="currency" required pattern="[A-Za-z]{3}" title="Three letters, such as EUR" defaultValue={trip.home_currency} /></label>
          <label>Add a country<select value="" disabled={countries.length >= 12} onChange={(e) => setCountries([...countries, e.target.value])}>
            <option value="" disabled>Choose</option>
            {allCountries.filter(([c]) => !countries.includes(c)).map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></label>
          {countries.length > 0 && <div className="wide chips">
            {countries.map((c) => <button key={c} type="button" aria-label={`Remove ${countryName(c)}`} onClick={() => setCountries(countries.filter((x) => x !== c))}>
              {countryName(c)}<Icon name="close" /></button>)}
          </div>}
        </fieldset>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="actions"><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></div>
      </form>
      {view.role === 'owner' && <DeleteTrip trip={trip} />}
    </Sheet>
  )
}
