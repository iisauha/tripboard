import { Icon } from '../Icon'
import { adds } from './AddSheet'
import type { TripView } from './view'

export const QuickActions = ({ view }: { view: TripView }) => view.canEdit ? (
  <nav className="quick" aria-label="Add">
    {adds.map((a) => <button key={a.label} aria-label={`Add ${a.label.toLowerCase()}`} onClick={() => view.open(a.to)}><span className="round"><Icon name={a.icon} /></span>{a.label}</button>)}
  </nav>
) : <div className="quick" />
