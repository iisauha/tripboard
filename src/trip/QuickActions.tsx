import { Icon, type IconName } from '../Icon'
import type { Open, TripView } from './view'

const actions: { label: string; icon: IconName; to: Open; anyone?: boolean }[] = [
  { label: 'New activity', icon: 'plus', to: { sheet: 'item', kind: 'activity' } },
  { label: 'Flight', icon: 'flight', to: { sheet: 'flight' } },
  { label: 'Stay', icon: 'lodging', to: { sheet: 'item', kind: 'lodging' } },
  { label: 'People', icon: 'people', to: { sheet: 'people' }, anyone: true },
]

export const QuickActions = ({ view }: { view: TripView }) => (
  <nav className="quick" aria-label="Add">
    {actions.filter((a) => view.canEdit || a.anyone).map((a) => (
      <button key={a.label} onClick={() => view.open(a.to)}><span className="round"><Icon name={a.icon} /></span>{a.label}</button>
    ))}
  </nav>
)
