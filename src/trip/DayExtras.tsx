import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon, type IconName } from '../Icon'
import { supabase, type Item, type OptionGroup } from '../supabase'
import { clock } from '../time'
import { useSave } from '../tools/live'
import { before } from './alarm'
import { UndecidedRows } from './BackupList'
import { undecided } from './backups'
import type { Hint } from './gaps'
import { ItemRow } from './ItemRow'
import type { OpenRide } from './ScheduleDay'
import type { TripView } from './view'

const Extra = ({ icon, title, count, children }: { icon: IconName; title: string; count: number; children: ReactNode }) => (
  <details><summary><span className="plainicon"><Icon name={icon} /></span><span className="name">{title}</span>{count > 0 && <span className="when">{count}</span>}<Icon name="down" /></summary>{children}</details>
)

// Under the day, folded away: what is easy to forget that day, then Extras, the ideas for
// that day that are not on its itinerary. They stay out of the schedule and the day's route.
export function DayExtras({ view, day, days, hints, groups, onRide, onHidden, onAlarm, onGroups }: {
  view: TripView; day: string; days: string[]; hints: Hint[]; groups: OptionGroup[]; onRide: OpenRide; onHidden: () => void; onAlarm: () => Promise<void>; onGroups: () => void
}) {
  // Options in a group are left out, because they wait for a choice: rides by their flight,
  // backups on their event, and a choice nobody has made yet in one row of its own.
  const all = view.items.filter((i) => !i.day && i.kind !== 'flight' && !i.option_group_id)
  // One for no day in particular shows under every day, and so does one whose day left the trip.
  const anyDay = all.filter((i) => !i.extra_day || !days.includes(i.extra_day))
  const items = [...all.filter((i) => i.extra_day === day), ...anyDay]
  const choices = undecided(groups, view.items)
  const loose = items.length + choices.length
  if (!hints.length && !loose && !view.canEdit) return null
  const city = (id: string | null) => view.cities.find((c) => c.id === id)?.name
  return (
    <section className="card extras">
      {hints.length > 0 && <Extra icon="bulb" title="Easy to forget" count={hints.length}><Hints view={view} hints={hints} onRide={onRide} onDone={onHidden} onAlarm={onAlarm} /></Extra>}
      {(loose > 0 || view.canEdit) && <Extra icon="pin" title="Extras" count={loose}>
        <ul className="rows"><UndecidedRows view={view} choices={choices} onChanged={onGroups} />{items.map((i) => <ItemRow key={i.id} item={i} note={[anyDay.includes(i) && 'Any day', i.address ?? city(i.city_id)].filter(Boolean).join(' · ')} view={view} />)}</ul>
        {view.canEdit && <button className="addtoday" onClick={() => view.open({ sheet: 'add', extra: day })}><span className="badge"><Icon name="plus" /></span>Add to Extras</button>}</Extra>}
    </section>
  )
}

const icons = { bag: 'bag', phone: 'phone', walk: 'walk', bell: 'bell' } as const

// The in-between things of one day, each to add or dismiss.
function Hints({ hints, view, onRide, onDone, onAlarm }: { hints: Hint[]; view: TripView; onRide: OpenRide; onDone: () => void; onAlarm: () => Promise<void> }) {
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
    <ul className="rows hints">{hints.map((h) => h.alarm ? <AlarmRow key={`alarm:${h.alarm.day}`} hint={h} alarm={h.alarm} view={view} busy={busy} onSaved={onAlarm} onDone={() => void run(h, () => hide(h))} /> : (
      <li key={h.id}>
        <Icon name={h.icon in icons ? icons[h.icon as keyof typeof icons] : h.icon} />
        <p className="name">{h.title}<small>{h.detail}</small></p>
        <div>
          {(h.add || h.change) && <button disabled={busy} aria-label={`${h.add || h.change!.to.bags_time ? 'Add' : 'Update'}: ${h.title}`} onClick={() => void accept(h)}>{busy && working === h.id ? 'Saving…' : h.add || h.change!.to.bags_time ? 'Add' : h.change!.to.travel_minutes ? 'Add the walk' : 'Update'}</button>}
          {h.open && <button aria-label={`Edit: ${h.title}`} onClick={() => view.open({ sheet: 'item', kind: h.open!.kind, item: h.open })}>Edit</button>}
          {h.ride && <button aria-label={`Pick a ride: ${h.title}`} onClick={() => onRide(h.ride!)}>Pick a ride</button>}
          <button className="dismiss" disabled={busy} aria-label={`Dismiss: ${h.title}`} onClick={() => void run(h, () => hide(h))}>Dismiss</button>
        </div>
      </li>))}</ul>
    {error && <p role="alert" className="error">{error}</p>}
  </>
}

// When to wake up. A phone's time wheel reports every step, so the time is saved once it rests.
function AlarmRow({ hint, alarm, view, busy, onSaved, onDone }: {
  hint: Hint; alarm: NonNullable<Hint['alarm']>; view: TripView; busy: boolean; onSaved: () => Promise<void>; onDone: () => void
}) {
  const [draft, setDraft] = useState<string>()
  const timer = useRef(0)
  const { error, setError, save } = useSave()
  useEffect(() => () => window.clearTimeout(timer.current), [])
  function pick(time: string) {
    if (!time) return
    window.clearTimeout(timer.current)
    setError('')
    setDraft(time)
    timer.current = window.setTimeout(async () => {
      const minutes_before = before(alarm.first, time)
      if (minutes_before === undefined) setError('That is after the first thing you have to be up for.')
      else if (await save(() => supabase.from('alarms').upsert({ trip_id: view.trip.id, day: alarm.day, minutes_before }, { onConflict: 'trip_id,day' }))) await onSaved()
      setDraft((now) => (now === time ? undefined : now))
    }, 700)
  }
  const title = draft ? `Set alarm for ${clock(draft)}` : hint.title
  return (
    <li>
      <Icon name="bell" />
      <p className="name">{title}<small>{hint.detail}</small></p>
      <div>
        <span className="retime"><span aria-hidden="true">Change time</span>
          <input type="time" aria-label="Alarm time" value={draft ?? alarm.time} onClick={(e) => { try { e.currentTarget.showPicker() } catch { /* The field still takes typing. */ } }} onChange={(e) => pick(e.target.value)} /></span>
        <button className="dismiss" disabled={busy || draft !== undefined} aria-label={`Done: ${title}`} onClick={onDone}>Done</button>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
    </li>
  )
}
