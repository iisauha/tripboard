import { useState, type FormEvent } from 'react'
import { Cover } from '../Cover'
import { Actions, Big, Line, Lines, PickDate, TextButton } from '../Form'
import { coverCity } from '../places/cities'
import { Sheet } from '../Sheet'
import { supabase } from '../supabase'
import { dayRange, today } from '../time'
import { pickFile } from '../tools/files'
import { useSave } from '../tools/live'
import { DeleteTrip } from './DeleteTrip'
import { shrinkPhoto } from './photo'
import type { TripView } from './view'

type Panel = 'cover' | 'name' | 'dates' | 'delete'
const titles: Record<Panel, string> = { cover: 'Cover photo', name: 'Name', dates: 'Dates', delete: 'Delete trip' }

// A list of what can change, each with its own small screen that saves by itself.
export function EditTrip({ view, onClose }: { view: TripView; onClose: () => void }) {
  const { trip, cities, members, cover } = view
  const [panel, setPanel] = useState<Panel>()
  const back = () => setPanel(undefined)
  const saved = () => { back(); void view.reload() }
  return (
    <Sheet title={panel ? titles[panel] : 'Trip settings'} onClose={onClose}>
      {!panel && <><Lines>
        <Line icon="photo" title="Cover photo" value={cover ? 'Your photo' : 'From the city'} onClick={() => setPanel('cover')} />
        <Line icon="edit" title="Name" value={trip.title} onClick={() => setPanel('name')} />
        <Line icon="pin" title="Places" value={cities.length || 'None yet'} onClick={() => view.open({ sheet: 'places' })} />
        <Line icon="calendar" title="Dates" value={dayRange(trip.start_date, trip.end_date)} onClick={() => setPanel('dates')} />
        <Line icon="people" title="People" value={members.length} onClick={() => view.open({ sheet: 'people' })} />
      </Lines>{view.role === 'owner' && <TextButton danger onClick={() => setPanel('delete')}>Delete trip</TextButton>}</>}
      {panel === 'cover' && <CoverPhoto view={view} onSaved={saved} />}
      {panel === 'name' && <Name view={view} onSaved={saved} />}
      {panel === 'dates' && <Dates view={view} onSaved={saved} />}
      {panel === 'delete' && <DeleteTrip trip={trip} onKeep={back} />}
    </Sheet>
  )
}

type Part = { view: TripView; onSaved: () => void }

function CoverPhoto({ view: { trip, cover, cities }, onSaved }: Part) {
  const { busy, error, setError, save } = useSave()
  const covers = () => supabase.from('trip_covers')
  async function choose(file: File) {
    let image: string
    try { image = await shrinkPhoto(file) } catch { return setError("That file couldn't be opened as a photo. Try a JPEG or PNG.") }
    if (await save(() => covers().upsert({ trip_id: trip.id, image }))) onSaved()
  }
  return <>
    <div className="coverpick"><Cover image={cover} city={coverCity(cities, today())} name={trip.title} /></div>
    {error && <p role="alert" className="error">{error}</p>}
    <Actions>
      <button className="primary" disabled={busy} onClick={() => pickFile('image/*', (f) => void choose(f))}>{busy ? 'Saving…' : 'Choose a photo'}</button>
      {cover && <button disabled={busy} onClick={() => void save(() => covers().delete().eq('trip_id', trip.id)).then((ok) => ok && onSaved())}>Use the city's</button>}
    </Actions>
  </>
}

function Name({ view: { trip }, onSaved }: Part) {
  const { busy, error, save } = useSave()
  const [title, setTitle] = useState(trip.title)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (await save(() => supabase.from('trips').update({ title: title.trim() }).eq('id', trip.id))) onSaved()
  }
  return (
    <form onSubmit={(e) => void submit(e)}>
      <fieldset disabled={busy}><Big label="Trip name" icon="edit" required maxLength={120} pattern=".*\S.*" title="A name" value={title} onChange={(e) => setTitle(e.target.value)} /></fieldset>
      {error && <p role="alert" className="error">{error}</p>}
      <Actions><button className="primary" disabled={busy}>Save</button></Actions>
    </form>
  )
}

function Dates({ view: { trip, items }, onSaved }: Part) {
  const { busy, error, setError, save } = useSave()
  const [start, setStart] = useState(trip.start_date)
  const [end, setEnd] = useState(trip.end_date)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!start || !end) return setError('Pick the first and last day.')
    if (end < start) return setError('The last day is before the first.')
    // Flights may fall outside the trip, such as leaving the night before. So may what was
    // already outside, such as the ride to that flight.
    const outside = items.filter((i) => i.day && i.kind !== 'flight' && (i.day < start || i.day > end)
      && i.day >= trip.start_date && i.day <= trip.end_date).length
    if (outside) return setError(`${outside === 1 ? '1 plan falls' : `${outside} plans fall`} outside these dates. Move or delete ${outside === 1 ? 'it' : 'them'} first.`)
    if (await save(() => supabase.from('trips').update({ start_date: start, end_date: end }).eq('id', trip.id))) onSaved()
  }
  return (
    <form noValidate onSubmit={(e) => void submit(e)}>
      <fieldset disabled={busy} className="stack">
        <PickDate label="First day" value={start} onChange={setStart} />
        <PickDate label="Last day" value={end} min={start} onChange={setEnd} />
      </fieldset>
      {error && <p role="alert" className="error">{error}</p>}
      <Actions><button className="primary" disabled={busy}>Save</button></Actions>
    </form>
  )
}
