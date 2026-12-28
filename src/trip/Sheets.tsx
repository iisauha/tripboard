import { FlightForm } from '../FlightForm'
import { ItemForm } from '../ItemForm'
import { People } from '../People'
import { Destinations } from '../places/Destinations'
import { AddSheet } from './AddSheet'
import { EditTrip } from './EditTrip'
import { EventSheet } from './EventSheet'
import { ForkSheet } from './Fork'
import { LateSheet } from './LateSheet'
import { TravelSheet } from './TravelSheet'
import type { Open, TripView } from './view'

export function Sheets({ open, view, onClose }: { open: Open | null; view: TripView; onClose: () => void }) {
  const { trip, days, day, canEdit, members, role } = view
  const saved = () => { onClose(); view.reload() }
  switch (open?.sheet) {
    case 'add': return <AddSheet view={view} fork={open.fork} onClose={onClose} />
    case 'item': {
      const flight = view.flights.find((f) => f.item_id === open.item?.id)
      if (flight && open.item) return <FlightForm trip={trip} day={day} item={open.item} flight={flight} canEdit={canEdit} onClose={onClose} onSaved={saved} />
      return <ItemForm trip={trip} items={view.items} cities={view.cities} days={days} item={open.item} fork={open.fork} kind={open.kind} day={day} canEdit={canEdit} onClose={onClose}
        onSaved={open.fork ? () => { view.open({ sheet: 'fork', id: open.fork!.fork_id }); void view.reload() } : saved} />
    }
    case 'event': return <EventSheet id={open.id} view={view} onClose={onClose} />
    case 'late': return <LateSheet id={open.id} view={view} onClose={onClose} />
    case 'fork': {
      const fork = view.forks.rows?.find((f) => f.id === open.id)
      return fork ? <ForkSheet key={fork.id} fork={fork} view={view} onClose={onClose} /> : null
    }
    case 'travel': return <TravelSheet view={view} item={open.item} to={open.to} onClose={onClose} />
    case 'flight': return <FlightForm trip={trip} day={day} canEdit={canEdit} onClose={onClose} onSaved={saved} />
    case 'people': return <People tripId={trip.id} members={members} owner={role === 'owner'} onClose={onClose} />
    case 'trip': return <EditTrip view={view} onClose={onClose} />
    case 'places': return <Destinations view={view} onClose={onClose} />
    default: return null
  }
}
