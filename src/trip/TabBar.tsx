import { Icon } from '../Icon'
import type { Tab } from './cards'

export const TabBar = ({ tabs, current, onPick }: { tabs: Tab[]; current: string; onPick: (id: string) => void }) => (
  <nav className="tabbar" aria-label="Trip">
    {tabs.map((t) => <button key={t.id} aria-current={t.id === current ? 'page' : undefined} onClick={() => onPick(t.id)}>
      <Icon name={t.icon} /><span>{t.label}</span></button>)}
  </nav>
)
