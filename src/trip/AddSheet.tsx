import type { IconName } from '../Icon'
import { Line, Lines } from '../Form'
import { Sheet } from '../Sheet'
import { longWeekday } from '../time'
import type { InFork, Open, TripView } from './view'

// Everything that can be added, in the same order wherever it can be added.
export const adds: { label: string; long?: string; icon: IconName; to: Open }[] = [
  { label: 'Activity', icon: 'activity', to: { sheet: 'item', kind: 'activity' } },
  { label: 'Food', icon: 'food', to: { sheet: 'item', kind: 'food' } },
  { label: 'Travel', long: 'Walk, train or taxi', icon: 'walk', to: { sheet: 'item', kind: 'transport' } },
  { label: 'Stay', icon: 'lodging', to: { sheet: 'item', kind: 'lodging' } },
  { label: 'Flight', icon: 'flight', to: { sheet: 'flight' } },
]

export const AddSheet = ({ view, fork, onClose }: { view: TripView; fork?: InFork; onClose: () => void }) => (
  <Sheet title={`Add to ${fork ? `plan ${fork.fork_branch}` : longWeekday(view.day)}`} onClose={onClose}>
    <Lines>{adds.filter((a) => !fork || a.to.sheet === 'item').map((a) => <Line key={a.label} badge={a.icon} title={a.long ?? a.label} onClick={() => view.open(a.to.sheet === 'item' ? { ...a.to, fork } : a.to)} />)}</Lines>
  </Sheet>
)
