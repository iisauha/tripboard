import { Badge } from '../Icon'
import { shortDay } from '../time'
import { ItemRow } from './ItemRow'
import type { TripView } from './view'

export function ToBookCard({ view }: { view: TripView }) {
  const toBook = view.items.filter((i) => i.status === 'to_book')
  if (!toBook.length) return null
  return (
    <section className="card">
      <header><Badge name="bell" /><h2>Still to book</h2><span>{toBook.length}</span></header>
      <ul>{toBook.map((i) => <ItemRow key={i.id} item={i} when={i.day ? shortDay(i.day) : ''} view={view} />)}</ul>
    </section>
  )
}

export function IdeasCard({ view }: { view: TripView }) {
  const ideas = view.items.filter((i) => !i.day && i.status !== 'to_book')
  if (!ideas.length) return null
  return (
    <section className="card">
      <header><Badge name="bulb" /><h2>Ideas</h2></header>
      <ul>{ideas.map((i) => <ItemRow key={i.id} item={i} when="" view={view} />)}</ul>
    </section>
  )
}
