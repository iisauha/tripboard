import { useEffect, useState, type FormEvent } from 'react'
import { Actions, Big, Line, Lines, Pick, PickDate, TextButton } from '../Form'
import { Sheet } from '../Sheet'
import { supabase } from '../supabase'
import { dayRange, shortDay } from '../time'
import { allZones } from '../airports'
import { field, useSave } from '../tools/live'
import type { TripView } from '../trip/view'
import { nextDates, type City } from './cities'
import { findPhotos, firstPhoto, photoColumns, small, type Photo } from './photos'
import { guessZone } from './zones'
import './places.css'

type Panel = 'list' | 'new' | { city: City; photos?: boolean }

// Looks after the place is saved, so a slow photo search never holds anyone up.
export async function addFirstPhoto(id: string, name: string, zone: string | null) {
  const photo = await firstPhoto(name, zone)
  // Leaves it alone if someone renamed the place or chose a photo meanwhile.
  if (photo) await supabase.from('trip_cities').update(photoColumns(photo)).eq('id', id).eq('name', name).is('photo_url', null)
}

export function Destinations({ view, onClose }: { view: TripView; onClose: () => void }) {
  const cities = view.cities
  const [panel, setPanel] = useState<Panel>(cities.length ? 'list' : 'new')
  const back = () => { setPanel('list'); view.reload() }
  const title = panel === 'list' ? 'Places' : panel === 'new' ? 'Add a place' : panel.photos ? 'Photo' : panel.city.name
  return (
    <Sheet title={title} onClose={onClose}>
      {panel === 'new' ? <Form view={view} onDone={back} />
        : panel === 'list' ? <List view={view} onPick={setPanel} />
          : panel.photos ? <Photos city={panel.city} onDone={back} /> : <Form view={view} city={panel.city} onDone={back} onPhotos={() => setPanel({ city: panel.city, photos: true })} />}
    </Sheet>
  )
}

const datesOf = (c: City) => (c.arrive_on && c.leave_on ? dayRange(c.arrive_on, c.leave_on) : c.arrive_on ?? c.leave_on ? shortDay((c.arrive_on ?? c.leave_on)!) : 'No dates yet')

function List({ view, onPick }: { view: TripView; onPick: (panel: Panel) => void }) {
  return <>
    <Lines>{view.cities.map((c) => <Line key={c.id} icon="pin" title={c.name} value={datesOf(c)} onClick={view.canEdit ? () => onPick({ city: c }) : undefined} />)}</Lines>
    {view.cities.length === 0 && <p className="empty">No places yet.</p>}
    {view.canEdit && <TextButton onClick={() => onPick('new')}>Add a place</TextButton>}
  </>
}

const zones = allZones.map((z) => [z, z.replaceAll('_', ' '), z.split('/').at(-1)!.replaceAll('_', ' ')] as const)

function Form({ view, city, onDone, onPhotos }: { view: TripView; city?: City; onDone: () => void; onPhotos?: () => void }) {
  const { trip, cities } = view
  const { busy, error, setError, save } = useSave()
  const [sure, setSure] = useState(false)
  const next = nextDates(cities, trip.start_date, trip.end_date)
  const [name, setName] = useState(city?.name ?? '')
  const [zone, setZone] = useState(city?.time_zone ?? '')
  const [arrive, setArrive] = useState(city ? city.arrive_on ?? '' : next.arrive)
  const [leave, setLeave] = useState(city ? city.leave_on ?? '' : next.leave)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (arrive && leave && leave < arrive) return setError('It ends before it starts. Check the dates.')
    const row = { name: name.trim(), arrive_on: arrive || null, leave_on: leave || null, time_zone: zone || null }
    const id = city?.id ?? crypto.randomUUID()
    const renamed = city?.name !== row.name
    const table = supabase.from('trip_cities')
    if (!await save(() => city ? table.update({ ...row, ...renamed && photoColumns(null) }).eq('id', id)
      : table.insert({ ...row, id, trip_id: trip.id, position: Math.max(0, ...cities.map((c) => c.position)) + 1 }),
    "Couldn't save it. Check that the dates are in order.")) return
    onDone()
    if (renamed) void addFirstPhoto(id, row.name, row.time_zone).then(view.reload)
  }
  async function remove() {
    if (!sure) return setSure(true)
    if (await save(() => supabase.from('trip_cities').delete().eq('id', city!.id))) onDone()
  }
  return (
    <form onSubmit={(e) => void submit(e)}>
      <fieldset disabled={busy} className="stack">
        <Big label="City, region or country" icon="pin" name="name" required maxLength={120} pattern=".*\S.*" title="A place" value={name}
          onChange={(e) => { setName(e.target.value); setZone(guessZone(e.target.value) ?? '') }} />
        <PickDate label="Arrive" value={arrive} min={trip.start_date} max={trip.end_date} onChange={setArrive} />
        <PickDate label="Leave" value={leave} min={arrive || trip.start_date} max={trip.end_date} onChange={setLeave} />
        {city && <Pick label="Time zone" value={zone} onChange={setZone} options={[['', 'Not sure'], ...zones]} />}
        {onPhotos && <TextButton onClick={onPhotos}>Change photo</TextButton>}
      </fieldset>
      {error && <p role="alert" className="error">{error}</p>}
      {sure && <p className="hint">Plans you saved there stay on the trip.</p>}
      <Actions>
        <button className="primary" disabled={busy}>{busy ? 'Saving…' : city ? 'Save' : 'Add place'}</button>
        {city && <button type="button" className="danger" disabled={busy} onClick={() => void remove()}>{sure ? 'Really remove?' : 'Remove'}</button>}
      </Actions>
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
    findPhotos(text, city.time_zone, stop.signal).then(setFound, () => { if (!stop.signal.aborted) setFound('failed') })
    return () => stop.abort()
  }, [text, city.time_zone])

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
