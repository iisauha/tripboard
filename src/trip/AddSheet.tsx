import type { IconName } from '../Icon'
import { Line, Lines } from '../Form'
import { kindNames } from '../kinds'
import { Sheet } from '../Sheet'
import { longWeekday } from '../time'
import type { InFork, Open, TripView } from './view'

// Everything that can be added, in the same order wherever it can be added.
export const adds: { label: string; icon: IconName; to: Open }[] = [
  { label: kindNames.activity, icon: 'activity', to: { sheet: 'item', kind: 'activity' } },
  { label: kindNames.food, icon: 'food', to: { sheet: 'item', kind: 'food' } },
  { label: kindNames.transport, icon: 'walk', to: { sheet: 'travel' } },
  { label: kindNames.lodging, icon: 'lodging', to: { sheet: 'item', kind: 'lodging' } },
  { label: kindNames.flight, icon: 'flight', to: { sheet: 'flight' } },
]

export const AddSheet = ({ view, fork, extra, onClose }: { view: TripView; fork?: InFork; extra?: string; onClose: () => void }) => (
  <Sheet title={`Add to ${extra ? `${longWeekday(extra)} extras` : fork ? `plan ${fork.fork_branch}` : longWeekday(view.day)}`} onClose={onClose}>
    <Lines>{adds.filter((a) => (extra ? a.to.sheet === 'item' && a.to.kind !== 'lodging' : !fork || a.to.sheet === 'item')).map((a) => <Line key={a.label} badge={a.icon} title={a.label} onClick={() => view.open(a.to.sheet === 'item' ? { ...a.to, fork, extra } : a.to)} />)}</Lines>
  </Sheet>
)
