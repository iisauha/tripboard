import { FlightForm } from '../FlightForm'
import { ItemForm } from '../ItemForm'
import { People } from '../People'
import { Destinations } from '../places/Destinations'
import { AddSheet } from './AddSheet'
import { EditTrip } from './EditTrip'
import type { Open, TripView } from './view'

export function Sheets({ open, view, onClose }: { open: Open | null; view: TripView; onClose: () => void }) {
  const { trip, days, day, canEdit, members, role } = view
  const saved = () => { onClose(); view.reload() }
  switch (open?.sheet) {
    case 'add': return <AddSheet view={view} fork={open.fork} onClose={onClose} />
    case 'item': return <ItemForm view={view} trip={trip} items={view.items} days={days} item={open.item} fork={open.fork} kind={open.kind} day={day} canEdit={canEdit} onClose={onClose} onSaved={saved} />
    case 'flight': return <FlightForm trip={trip} day={day} onClose={onClose} onSaved={saved} />
    case 'people': return <People tripId={trip.id} members={members} owner={role === 'owner'} onClose={onClose} />
    case 'trip': return <EditTrip view={view} onClose={onClose} onSaved={saved} />
    case 'places': return <Destinations view={view} onClose={onClose} />
    default: return null
  }
}
