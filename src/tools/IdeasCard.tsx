import { useState, type FormEvent } from 'react'
import { Badge, Icon } from '../Icon'
import { Sheet } from '../Sheet'
import { clock, longDay, shortDay } from '../time'
import { supabase, type Item, type Kind } from '../supabase'
import { ItemRow } from '../trip/ItemRow'
import type { TripView } from '../trip/view'
import { Unavailable } from './ExpensesCard'
import { asLink, field, nameOf, useRows, useSave } from './live'
import './tools.css'

type City = { id: string; name: string; time_zone: string; arrive_on: string | null; leave_on: string | null }
type Group = { id: string; title: string; day: string | null; start_time: string | null; chosen_item_id: string | null }
type Vote = { item_id: string; user_id: string }
const KINDS: [Kind, string][] = [['food', 'Food'], ['activity', 'Activity'], ['lodging', 'Stay'], ['transport', 'Transport'], ['note', 'Note']]

// Everything not on a day yet, sorted by city.
export function IdeasCard({ view }: { view: TripView }) {
  const { trip, items, canEdit } = view
  const cities = useRows<City>(trip.id, 'trip_cities', 'id, name, time_zone, arrive_on, leave_on', 'arrive_on')
  const [city, setCity] = useState('')
  const [panel, setPanel] = useState<'idea' | 'cities' | null>(null)
  const list = cities.rows ?? []
  const picked = list.some((c) => c.id === city) ? city : ''
  const ideas = items.filter((i) => !i.day && i.kind !== 'flight' && i.status !== 'to_book' && !i.option_group_id)
  const shown = ideas.filter((i) => !picked || i.city_id === picked)
  if (!canEdit && !ideas.length) return null
  return (
    <section className="card">
      <header><Badge name="bulb" /><h2>Ideas</h2>
        {canEdit && <button className="cardicon add" aria-label="Add an idea" onClick={() => setPanel('idea')}><Icon name="plus" /></button>}</header>
      {list.length > 0 && <div className="pills" role="group" aria-label="City">
        <button aria-pressed={!picked} onClick={() => setCity('')}>All</button>
        {list.map((c) => <button key={c.id} aria-pressed={picked === c.id} onClick={() => setCity(c.id)}>{c.name}</button>)}
      </div>}
      <ul>{shown.map((i) => <ItemRow key={i.id} item={i} when={picked ? '' : list.find((c) => c.id === i.city_id)?.name ?? ''} view={view} />)}</ul>
      {shown.length === 0 && <p className="empty">Save places here until you know the day.</p>}
      {canEdit && <button className="more" onClick={() => setPanel('cities')}>{list.length ? 'Edit cities' : 'Add cities'}</button>}
      {panel === 'idea' && <NewIdea view={view} cities={list} city={picked} onClose={() => setPanel(null)} onSaved={() => { setPanel(null); view.reload() }} />}
      {panel === 'cities' && <Cities view={view} cities={list} onChanged={() => void cities.reload()} onClose={() => { setPanel(null); view.reload() }} />}
    </section>
  )
}

function NewIdea({ view, cities, city, group, onClose, onSaved }: {
  view: TripView; cities: City[]; city: string; group?: Group; onClose: () => void; onSaved: () => void
}) {
  const { busy, error, save } = useSave()
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const url = field(f, 'url')
    if (await save(() => supabase.from('items').insert({
      trip_id: view.trip.id, title: field(f, 'title'), kind: field(f, 'kind'), city_id: field(f, 'city') || null,
      url: url ? asLink(url) : null, notes: field(f, 'notes') || null, option_group_id: group?.id ?? null,
    }))) onSaved()
  }
  return (
    <Sheet title={group ? `Add an option for ${group.title}` : 'Add an idea'} onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <fieldset disabled={busy}>
          <label className="wide">Name<input name="title" required maxLength={200} /></label>
          <label>Type<select name="kind" defaultValue={group ? 'food' : 'activity'}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>City<select name="city" defaultValue={city}><option value="">Not set</option>{cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label className="wide">Link<input name="url" inputMode="url" maxLength={1990} /></label>
          <label className="wide">Notes<textarea name="notes" rows={2} maxLength={5000} /></label>
        </fieldset>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="actions"><button className="primary" disabled={busy}>Add</button></div>
      </form>
    </Sheet>
  )
}

function Cities({ view, cities, onChanged, onClose }: { view: TripView; cities: City[]; onChanged: () => void; onClose: () => void }) {
  const { busy, error, save } = useSave()
  const { trip } = view
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone
  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const f = new FormData(form)
    if (await save(() => supabase.from('trip_cities').insert({
      trip_id: trip.id, name: field(f, 'name'), time_zone: field(f, 'zone'), arrive_on: field(f, 'arrive') || null, leave_on: field(f, 'leave') || null,
    }), "Couldn't add it. Check that the dates are in order.")) { form.reset(); onChanged() }
  }
  return (
    <Sheet title="Cities" onClose={onClose}>
      <ul className="rows">{cities.map((c) => (
        <li key={c.id}><span className="name">{c.name}<small>{[c.arrive_on && shortDay(c.arrive_on), c.leave_on && shortDay(c.leave_on)].filter(Boolean).join(' to ')}</small></span>
          <button className="cardicon" aria-label={`Remove ${c.name}`} disabled={busy}
            onClick={() => void save(() => supabase.from('trip_cities').delete().eq('id', c.id)).then((ok) => ok && onChanged())}><Icon name="close" /></button></li>
      ))}</ul>
      <form onSubmit={(e) => void add(e)}>
        <fieldset disabled={busy}>
          <label className="wide">City<input name="name" required maxLength={120} /></label>
          <label>Arrive<input name="arrive" type="date" min={trip.start_date} max={trip.end_date} /></label>
          <label>Leave<input name="leave" type="date" min={trip.start_date} max={trip.end_date} /></label>
          <label className="wide">Time zone<select name="zone" defaultValue={here}>
            {[...new Set([here, ...Intl.supportedValuesOf('timeZone')])].map((z) => <option key={z} value={z}>{z.replaceAll('_', ' ')}</option>)}</select></label>
        </fieldset>
        <p className="hint">Removing a city keeps its ideas.</p>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="actions"><button className="primary" disabled={busy}>Add city</button></div>
      </form>
    </Sheet>
  )
}

// Several places competing for one slot. Everyone votes, an editor picks.
export function VoteCard({ view }: { view: TripView }) {
  const { trip, items, canEdit, userId } = view
  const groups = useRows<Group>(trip.id, 'option_groups', 'id, title, day, start_time, chosen_item_id', 'day')
  const votes = useRows<Vote>(trip.id, 'option_votes', 'item_id, user_id', 'created_at')
  const cities = useRows<City>(trip.id, 'trip_cities', 'id, name, time_zone, arrive_on, leave_on', 'arrive_on')
  const { busy, error, save } = useSave()
  const [panel, setPanel] = useState<'new' | Group | null>(null)
  const [reopened, setReopened] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  if (!groups.rows || !votes.rows) return groups.failed || votes.failed
    ? <Unavailable title="Decide together" icon="heart" retry={() => { void groups.reload(); void votes.reload() }} /> : null
  if (!canEdit && !groups.rows.length) return null
  const refresh = () => { void groups.reload(); void votes.reload(); view.reload() }

  async function vote(item: Item, mine: boolean) {
    const table = supabase.from('option_votes')
    if (await save(() => (mine ? table.delete().eq('item_id', item.id).eq('user_id', userId)
      : table.insert({ trip_id: trip.id, item_id: item.id })))) void votes.reload()
  }
  async function choose(group: Group, item: Item | null) {
    if (await save(() => supabase.rpc('choose_option', { p_group: group.id, p_item: item?.id ?? null }))) { setReopened(null); refresh() }
  }
  async function remove(group: Group) {
    if (deleting !== group.id) return setDeleting(group.id)
    if (await save(() => supabase.from('option_groups').delete().eq('id', group.id))) refresh()
  }

  return (
    <section className="card">
      <header><Badge name="heart" /><h2>Decide together</h2>
        {canEdit && <button className="cardicon add" aria-label="Add a decision" onClick={() => setPanel('new')}><Icon name="plus" /></button>}</header>
      {groups.rows.length === 0 && <p className="empty">Can't pick a dinner spot? List the options and everyone votes.</p>}
      {groups.rows.map((g) => {
        const options = items.filter((i) => i.option_group_id === g.id)
        const winner = options.find((i) => i.id === g.chosen_item_id)
        const settled = winner && reopened !== g.id
        const tally = (i: Item) => votes.rows!.filter((v) => v.item_id === i.id)
        return (
          <div key={g.id} className="decision">
            <div className="split"><h3>{g.title}</h3><span>{[g.day && shortDay(g.day), clock(g.start_time)].filter(Boolean).join(', ')}</span></div>
            <ul>{(settled ? [winner] : [...options].sort((a, b) => tally(b).length - tally(a).length || a.title.localeCompare(b.title))).map((i) => {
              const voters = tally(i)
              const mine = voters.some((v) => v.user_id === userId)
              return <li key={i.id} className="option">
                <button className="optionname" onClick={() => view.open({ sheet: 'item', kind: i.kind, item: i })}>
                  <span className="name">{i.title}{voters.length > 0 && <small>{voters.map((v) => nameOf(view, v.user_id)).join(', ')}</small>}</span></button>
                {settled ? <span className="chosen"><Icon name="check" />Chosen</span> : <>
                  <button className="vote" aria-pressed={mine} aria-label={`Vote for ${i.title}, ${voters.length} so far`} disabled={busy} onClick={() => void vote(i, mine)}>
                    <Icon name="heart" />{voters.length}</button>
                  {canEdit && <button disabled={busy} onClick={() => void choose(g, i)}>Pick</button>}</>}
              </li>
            })}</ul>
            {canEdit && <div className="cardlinks">
              {settled ? <button className="more" onClick={() => setReopened(g.id)}>Change</button>
                : <button className="more" onClick={() => setPanel(g)}>Add option</button>}
              {winner && !settled && <button className="more" onClick={() => void choose(g, null)}>Clear choice</button>}
              <button className="more quiet" onClick={() => void remove(g)}>{deleting === g.id ? 'Tap again to delete' : 'Delete'}</button>
            </div>}
          </div>
        )
      })}
      {error && <p role="alert" className="error">{error}</p>}
      {panel === 'new' && <NewDecision view={view} onClose={() => setPanel(null)} onSaved={() => { setPanel(null); refresh() }} />}
      {panel && panel !== 'new' && <NewIdea view={view} cities={cities.rows ?? []} city="" group={panel} onClose={() => setPanel(null)} onSaved={() => { setPanel(null); refresh() }} />}
    </section>
  )
}

function NewDecision({ view, onClose, onSaved }: { view: TripView; onClose: () => void; onSaved: () => void }) {
  const { trip, days, day, items } = view
  const { busy, error, save } = useSave()
  const free = items.filter((i) => !i.day && i.kind !== 'flight' && !i.option_group_id)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const id = crypto.randomUUID()
    const typed = field(f, 'options').split('\n').map((s) => s.trim().slice(0, 200)).filter(Boolean)
    const existing = f.getAll('idea').map(String)
    if (await save(async () => {
      const made = await supabase.from('option_groups').insert({ id, trip_id: trip.id, title: field(f, 'title'), day: field(f, 'day') || null, start_time: field(f, 'time') || null })
      if (made.error) return made
      const added = typed.length ? await supabase.from('items').insert(typed.map((title) => ({ trip_id: trip.id, title, kind: field(f, 'kind'), option_group_id: id }))) : made
      if (added.error || !existing.length) return added
      return supabase.from('items').update({ option_group_id: id }).in('id', existing)
    })) onSaved()
  }
  return (
    <Sheet title="Decide together" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <fieldset disabled={busy}>
          <label className="wide">What are you choosing?<input name="title" required maxLength={120} placeholder="Dinner on the first night" /></label>
          <label>Day<select name="day" defaultValue={day}><option value="">Not sure yet</option>{days.map((d) => <option key={d} value={d}>{longDay(d)}</option>)}</select></label>
          <label>Time<input name="time" type="time" /></label>
          <label className="wide">Type<select name="kind">{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="wide">Options, one per line<textarea name="options" rows={4} maxLength={5000} /></label>
        </fieldset>
        {free.length > 0 && <><h3 className="over">Or use saved ideas</h3><ul className="rows">{free.map((i) => (
          <li key={i.id}><label className="inline"><input type="checkbox" name="idea" value={i.id} /><span className="name">{i.title}</span></label></li>))}</ul></>}
        <p className="hint">The one you pick moves onto that day.</p>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="actions"><button className="primary" disabled={busy}>Start voting</button></div>
      </form>
    </Sheet>
  )
}

// Shown under an item's form, so an existing idea can be given a city.
export function ItemCity({ item, tripId, onChanged }: { item: Item; tripId: string; onChanged: () => void }) {
  const { rows } = useRows<City>(tripId, 'trip_cities', 'id, name, time_zone, arrive_on, leave_on', 'arrive_on')
  const [city, setCity] = useState(item.city_id ?? '')
  const { busy, error, save } = useSave()
  if (!rows?.length) return null
  return <>
    <label className="spaced">City<select value={city} disabled={busy} onChange={(e) => {
      const next = e.target.value
      void save(() => supabase.from('items').update({ city_id: next || null }).eq('id', item.id)).then((ok) => { if (ok) { setCity(next); onChanged() } })
    }}><option value="">Not set</option>{rows.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    {error && <p role="alert" className="error">{error}</p>}
  </>
}
