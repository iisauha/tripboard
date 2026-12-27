import { useEffect, useState, type FormEvent } from 'react'
import { Icon } from '../Icon'
import { Sheet } from '../Sheet'
import { supabase } from '../supabase'
import { shortDay } from '../time'
import { allZones } from '../airports'
import { field, useSave } from '../tools/live'
import type { TripView } from '../trip/view'
import { nextDates, type City } from './cities'
import { Credit, PlacePhoto } from './PlacePhoto'
import { findPhotos, firstPhoto, photoColumns, small, type Photo } from './photos'
import { guessZone } from './zones'
import './places.css'

type Panel = 'list' | 'new' | { city: City; photos?: boolean }

// Looks after the place is saved, so a slow photo search never holds anyone up.
export async function addFirstPhoto(id: string, name: string) {
  const photo = await firstPhoto(name)
  // Leaves it alone if someone renamed the place or chose a photo meanwhile.
  if (photo) await supabase.from('trip_cities').update(photoColumns(photo)).eq('id', id).eq('name', name).is('photo_url', null)
}

export function Destinations({ view, onClose }: { view: TripView; onClose: () => void }) {
  const cities = view.cities
  const [panel, setPanel] = useState<Panel>(cities.length ? 'list' : 'new')
  const back = () => { setPanel('list'); view.reload() }
  const title = panel === 'list' ? 'Destinations' : panel === 'new' ? 'Add a destination' : panel.photos ? `Photo for ${panel.city.name}` : panel.city.name
  return (
    <Sheet title={title} onClose={onClose}>
      {panel === 'new' ? <Form view={view} onDone={back} />
        : panel === 'list' ? <List view={view} onPick={setPanel} />
          : panel.photos ? <Photos city={panel.city} onDone={back} /> : <Form view={view} city={panel.city} onDone={back} />}
    </Sheet>
  )
}

function List({ view, onPick }: { view: TripView; onPick: (panel: Panel) => void }) {
  return <>
    <ul className="places">{view.cities.map((c) => (
      <li key={c.id}>
        <button className="placephoto" disabled={!view.canEdit} aria-label={`Change the photo of ${c.name}`} onClick={() => onPick({ city: c, photos: true })}><PlacePhoto city={c} name={c.name} size="small" /></button>
        <button className="placename" disabled={!view.canEdit} onClick={() => onPick({ city: c })}>{c.name}
          <small>{[c.arrive_on, c.leave_on].filter((d) => d !== null).map(shortDay).join(' to ') || (view.canEdit ? 'Set dates' : 'No dates yet')}</small></button>
        <Credit city={c} />
      </li>))}</ul>
    {view.cities.length === 0 && <p className="empty">No destinations yet.</p>}
    {view.canEdit && <div className="actions"><button className="primary" onClick={() => onPick('new')}><Icon name="plus" />Add a destination</button></div>}
  </>
}

function Form({ view, city, onDone }: { view: TripView; city?: City; onDone: () => void }) {
  const { trip, cities } = view
  const { busy, error, save } = useSave()
  const [sure, setSure] = useState(false)
  const next = nextDates(cities, trip.start_date, trip.end_date)
  const [zone, setZone] = useState(city?.time_zone ?? '')
  const [arrive, setArrive] = useState(city ? city.arrive_on ?? '' : next.arrive)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const row = { name: field(f, 'name'), arrive_on: arrive || null, leave_on: field(f, 'leave') || null, time_zone: zone || null }
    const id = city?.id ?? crypto.randomUUID()
    const renamed = city?.name !== row.name
    const table = supabase.from('trip_cities')
    if (!await save(() => city ? table.update({ ...row, ...renamed && photoColumns(null) }).eq('id', id)
      : table.insert({ ...row, id, trip_id: trip.id, position: Math.max(0, ...cities.map((c) => c.position)) + 1 }),
    "Couldn't save it. Check that the dates are in order.")) return
    onDone()
    if (renamed) void addFirstPhoto(id, row.name).then(view.reload)
  }
  async function remove() {
    if (!sure) return setSure(true)
    if (await save(() => supabase.from('trip_cities').delete().eq('id', city!.id))) onDone()
  }
  return (
    <form onSubmit={(e) => void submit(e)}>
      <fieldset disabled={busy}>
        <label className="wide">Place<input name="name" required maxLength={120} defaultValue={city?.name} placeholder="A city, region or country"
          onChange={(e) => setZone(guessZone(e.target.value) ?? '')} /></label>
        <label>Arrive<input name="arrive" type="date" min={trip.start_date} max={trip.end_date} value={arrive} onChange={(e) => setArrive(e.target.value)} /></label>
        <label>Leave<input name="leave" type="date" min={arrive || trip.start_date} max={trip.end_date} defaultValue={city ? city.leave_on ?? '' : next.leave} /></label>
        <label className="wide">Time zone<select value={zone} onChange={(e) => setZone(e.target.value)}>
          <option value="">Not sure</option>{allZones.map((z) => <option key={z} value={z}>{z.replaceAll('_', ' ')}</option>)}</select></label>
      </fieldset>
      <p className="hint">The place name is sent to Wikimedia Commons to find a photo.</p>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="actions">
        {city && <button type="button" disabled={busy} onClick={() => void remove()}>{sure ? 'Tap again to remove' : 'Remove'}</button>}
        <button className="primary" disabled={busy}>{busy ? 'Saving…' : city ? 'Save' : 'Add'}</button>
      </div>
      {sure && <p className="hint">Its saved ideas and plans stay on the trip.</p>}
    </form>
  )
}

function Photos({ city, onDone }: { city: City; onDone: () => void }) {
  const { busy, error, save } = useSave()
  const [text, setText] = useState(city.name)
  const [found, setFound] = useState<Photo[] | 'failed'>()

  useEffect(() => {
    const stop = new AbortController()
    setFound(undefined)
    findPhotos(text, stop.signal).then(setFound, () => { if (!stop.signal.aborted) setFound('failed') })
    return () => stop.abort()
  }, [text])

  const choose = async (photo: Photo | null) => {
    if (await save(() => supabase.from('trip_cities').update(photoColumns(photo)).eq('id', city.id))) onDone()
  }
  return <>
    <form className="photosearch" onSubmit={(e) => { e.preventDefault(); setText(field(new FormData(e.currentTarget), 'q')) }}>
      <input name="q" type="search" aria-label="Search for a photo" required maxLength={120} defaultValue={city.name} />
      <button>Search</button>
    </form>
    {!found && <p className="empty" role="status">Looking for photos…</p>}
    {found === 'failed' && <p role="alert" className="error">Couldn't reach Wikimedia Commons. Try again in a moment.</p>}
    {found?.length === 0 && <p className="empty">No photos found. Try a landmark or a nearby city.</p>}
    {Array.isArray(found) && <ul className="photogrid">{found.map((p) => (
      <li key={p.url}><button disabled={busy} aria-pressed={p.url === city.photo_url} aria-label={`Use the photo by ${p.credit}`} onClick={() => void choose(p)}>
        <img src={small(p.url)} alt="" loading="lazy" /></button><small>{p.credit}</small></li>))}</ul>}
    {error && <p role="alert" className="error">{error}</p>}
    <p className="hint">Free photos from Wikimedia Commons. The credit always shows with the photo.</p>
    {city.photo_url && <div className="actions"><button disabled={busy} onClick={() => void choose(null)}>Use a drawing instead</button></div>}
  </>
}
