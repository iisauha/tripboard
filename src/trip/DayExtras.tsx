import { useState, type ReactNode } from 'react'
import { Icon, type IconName } from '../Icon'
import { supabase, type Item, type OptionGroup } from '../supabase'
import { useSave } from '../tools/live'
import { UndecidedRows } from './BackupList'
import { undecided } from './backups'
import type { Hint } from './gaps'
import { ItemRow } from './ItemRow'
import type { OpenRide } from './ScheduleDay'
import type { TripView } from './view'

const Extra = ({ icon, title, count, children }: { icon: IconName; title: string; count: number; children: ReactNode }) => (
  <details><summary><span className="plainicon"><Icon name={icon} /></span><span className="name">{title}</span><span className="when">{count}</span><Icon name="down" /></summary>{children}</details>
)

// Under the day, folded away: what is easy to forget that day, and what has no day yet.
export function DayExtras({ view, hints, groups, onRide, onHidden, onGroups }: {
  view: TripView; hints: Hint[]; groups: OptionGroup[]; onRide: OpenRide; onHidden: () => void; onGroups: () => void
}) {
  // Options in a group are left out, because they wait for a choice: rides by their flight,
  // backups on their event, and a choice nobody has made yet in one row of its own.
  const items = view.items.filter((i) => !i.day && i.kind !== 'flight' && !i.option_group_id)
  const choices = undecided(groups, view.items)
  const loose = items.length + choices.length
  if (!hints.length && !loose) return null
  const city = (id: string | null) => view.cities.find((c) => c.id === id)?.name
  return (
    <section className="card extras">
      {hints.length > 0 && <Extra icon="bulb" title="Easy to forget" count={hints.length}><Hints view={view} hints={hints} onRide={onRide} onDone={onHidden} /></Extra>}
      {loose > 0 && <Extra icon="pin" title="No day yet" count={loose}>
        <ul className="rows"><UndecidedRows view={view} choices={choices} onChanged={onGroups} />{items.map((i) => <ItemRow key={i.id} item={i} when={city(i.city_id) ?? ''} view={view} />)}</ul></Extra>}
    </section>
  )
}

const icons = { bag: 'bag', phone: 'phone', walk: 'walk' } as const

// The in-between things of one day, each to add or dismiss.
function Hints({ hints, view, onRide, onDone }: { hints: Hint[]; view: TripView; onRide: OpenRide; onDone: () => void }) {
  const { busy, error, save } = useSave()
  const [working, setWorking] = useState('')
  const hide = (h: Hint) => supabase.from('hidden_hints').upsert({ trip_id: view.trip.id, hint: h.id }, { onConflict: 'trip_id,hint', ignoreDuplicates: true })

  async function run(h: Hint, work: () => PromiseLike<{ error: unknown }>) {
    setWorking(h.id)
    if (await save(work)) { onDone(); void view.reload() }
    setWorking('')
  }
  const accept = (h: Hint) => run(h, async () => {
    if (h.change) return supabase.from('items').update(h.change.to).eq('id', h.change.item.id)
    const added = await supabase.from('items').insert({ ...h.add!, trip_id: view.trip.id, status: h.add!.kind === 'lodging' ? 'to_book' : 'idea' }).select('*').single<Item>()
    if (added.error) return added
    // Added is dealt with, so it doesn't come back if the plan is renamed or removed.
    return hide(h)
  })
  return <>
    <ul className="rows hints">{hints.map((h) => (
      <li key={h.id}>
        <Icon name={h.icon in icons ? icons[h.icon as keyof typeof icons] : h.icon} />
        <p className="name">{h.title}<small>{h.detail}</small></p>
        <div>
          {(h.add || h.change) && <button disabled={busy} aria-label={`${h.add ? 'Add' : 'Update'}: ${h.title}`} onClick={() => void accept(h)}>{busy && working === h.id ? 'Saving…' : h.add ? 'Add' : h.change!.to.travel_minutes ? 'Add the walk' : 'Update'}</button>}
          {h.travel && <button aria-label={`Pick the way: ${h.title}`} onClick={() => view.open({ sheet: 'travel', to: h.travel })}>Pick the way</button>}
          {h.open && <button aria-label={`Edit: ${h.title}`} onClick={() => view.open({ sheet: 'item', kind: h.open!.kind, item: h.open })}>Edit</button>}
          {h.ride && <button aria-label={`Pick a ride: ${h.title}`} onClick={() => onRide(h.ride!)}>Pick a ride</button>}
          <button className="dismiss" disabled={busy} aria-label={`Dismiss: ${h.title}`} onClick={() => void run(h, () => hide(h))}>Dismiss</button>
        </div>
      </li>))}</ul>
    {error && <p role="alert" className="error">{error}</p>}
  </>
}
