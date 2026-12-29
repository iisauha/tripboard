import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Actions, Delete } from '../Form'
import { Icon } from '../Icon'
import { FindPlace, type Found } from '../maps/FindPlace'
import { cityFor, nearOn } from '../maps/near'
import { hasPosition } from '../maps/routes'
import { Sheet } from '../Sheet'
import { supabase, type Item } from '../supabase'
import { useSave } from '../tools/live'
import { positionUp } from './inside.ts'
import { fromHere } from './travel'
import type { TripView } from './view'
import './eventplaces.css'

const MOST = 6

// The places inside an event as bullets under its row. One tap opens the event, which has them all.
export function InsideBullets({ item, done, onOpen }: { item: Item; done?: boolean; onOpen: () => void }) {
  const places = item.places ?? []
  if (!places.length) return null
  // One more line is no longer than saying that there is one more.
  const shown = places.length > MOST + 1 ? places.slice(0, MOST) : places
  return (
    <button className={done ? 'inside done' : 'inside'} aria-label={`Inside ${item.title}: ${places.map((p) => p.title).join(', ')}`} onClick={onOpen}>
      {shown.map((p) => <span key={p.id}>{p.title}</span>)}
      {shown.length < places.length && <span className="rest">{places.length - shown.length} more</span>}
    </button>
  )
}

// The same places in the event's popup, a row each with its own way there from here.
export function InsideRows({ item, view }: { item: Item; view: TripView }) {
  const [open, setOpen] = useState<string | null>(null)
  const places = item.places ?? []
  const at = places.findIndex((p) => p.id === open)
  return <>
    {places.map((p) => {
      const maps = fromHere(p)
      const street = p.address?.startsWith(`${p.title}, `) ? p.address.slice(p.title.length + 2) : p.address
      return <li key={p.id} className="insiderow">
        <button type="button" onClick={() => setOpen(p.id)}><span className="plainicon"><Icon name="pin" /></span><span className="name">{p.title}{street && street !== p.title && <small>{street}</small>}</span></button>
        {maps && <a className="routelink" href={maps} target="_blank" rel="noopener noreferrer" aria-label={`Directions to ${p.title} from where you are, in Google Maps`}><Icon name="directions" /><span>Directions</span></a>}
      </li>
    })}
    {at >= 0 && createPortal(<PlaceSheet key={open} item={item} at={at} view={view} onClose={() => setOpen(null)} />, document.body)}
  </>
}

function PlaceSheet({ item, at, view, onClose }: { item: Item; at: number; view: TripView; onClose: () => void }) {
  const { busy, error, save } = useSave()
  const places = item.places!
  const p = places[at]!
  const maps = fromHere(p)
  const change = async (work: () => PromiseLike<{ error: unknown }>) => { if (await save(work)) { onClose(); void view.reload() } }
  const table = () => supabase.from('item_places')
  return (
    <Sheet title={p.title} onClose={onClose}>
      <p className="under"><span>Inside {item.title}</span>{p.address && <span>{p.address}</span>}</p>
      {error && <p role="alert" className="error">{error}</p>}
      <Actions>
        {maps && <a className="button primary" href={maps} target="_blank" rel="noopener noreferrer">Directions</a>}
        {view.canEdit && at > 0 && <button type="button" disabled={busy} onClick={() => void change(() => table().update({ position: positionUp(places, at) }).eq('id', p.id))}>Move up</button>}
        {view.canEdit && <Delete label="Remove" sure="Sure?" disabled={busy} onDelete={() => void change(() => table().delete().eq('id', p.id))} />}
      </Actions>
    </Sheet>
  )
}

// Finds a place and adds it right away, then is ready for the next one.
export function AddInside({ item, view, onClose }: { item: Item; view: TripView; onClose: () => void }) {
  const { busy, error, save } = useSave()
  const [added, setAdded] = useState<string[]>([])
  const day = item.day ?? view.day
  const placed = [item, ...(item.places ?? [])].find(hasPosition)
  async function add(found: Found) {
    if (await save(() => supabase.from('item_places').insert({
      trip_id: view.trip.id, item_id: item.id, title: found.title, address: found.address?.slice(0, 300) || null, lat: found.lat ?? null, lng: found.lng ?? null,
      // After the last one, also when two people add at once.
      position: Math.max(Date.now() / 1000, ...(item.places ?? []).map((p) => p.position + 1)),
    }))) { setAdded((all) => [...all, found.title]); void view.reload() }
  }
  return (
    <Sheet title="Add places" onClose={onClose}>
      <p className="under">Inside {item.title}</p>
      {added.length > 0 && <p className="hint" role="status">Added {added.join(', ')}.</p>}
      <fieldset className="bare" disabled={busy}>
        <FindPlace key={added.length} start="" icon="pin" placeholder={added.length ? 'Another place' : 'Place, or paste a link'} city={cityFor(day, view.cities)}
          near={placed ? { lat: placed.lat, lng: placed.lng } : nearOn(day, view.items, view.cities)} onFound={(found) => void add(found)} />
      </fieldset>
      {error && <p role="alert" className="error">{error}</p>}
      {added.length > 0 && <Actions><button type="button" className="primary" onClick={onClose}>Done</button></Actions>}
    </Sheet>
  )
}
