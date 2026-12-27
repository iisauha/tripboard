import { Badge } from '../Icon'
import type { TripView } from './view'

export function CostCard({ view }: { view: TripView }) {
  const totals = new Map<string, number>()
  for (const i of view.items) {
    if (i.cost_per_person && i.currency && i.plan === 'A') totals.set(i.currency, (totals.get(i.currency) ?? 0) + Number(i.cost_per_person))
  }
  if (!totals.size) return null
  return (
    <section className="card">
      <header><Badge name="wallet" /><h2>Planned cost</h2><span>per person</span></header>
      <ul className="totals">{[...totals].map(([c, n]) => <li key={c}><span className="name">{c}</span>
        <b>{n.toLocaleString(undefined, { style: 'currency', currency: c })}</b></li>)}</ul>
    </section>
  )
}
