import { useMemo, useState, type FormEvent } from 'react'
import { Actions, Delete, Pick } from '../Form'
import { PlacePicker } from '../maps/PlacePicker'
import { cityFor, nearOn } from '../maps/near'
import { hasPosition, type Stop } from '../maps/routes'
import { locate } from '../maps/useSpots'
import { Sheet } from '../Sheet'
import { supabase, type Item, type OptionGroup, type TravelMode, type WayPart } from '../supabase'
import { useRows, useSave } from '../tools/live'
import { addedBy } from './addedBy'
import { entrance } from './inside.ts'
import { ItemBits, ItemLines } from './ItemExtras'
import { addMode, modeOptions, placeIn, travelTitle } from './modes'
import { addRide } from './rides'
import { buildSchedule, ridePlace, wayTo } from './schedule'
import { aftersOn, fromHere, isBack, nextAfter, placeAfter, samePlace, spotsOn, wayUrl, type Spot } from './travel'
import type { TripView } from './view'
import { length } from './Timeline'
import { likelyMode, rowKey, setMinutes, startOf, usesMode, wayMinutes } from './ways'

const OTHER = 'other'
const FOUND = 'found'
const START = 'start'
const TIMES = [...Array.from({ length: 20 }, (_, n) => n + 1), 25, 30, 35, 40, 45, 50, 55, 60, 75, 90, 105, 120, 150, 180, 240, 300]
const place = (s: Spot | Item) => ({ address: s.address, lat: s.lat ?? null, lng: s.lng ?? null, ...(s.place_name ? { place_name: s.place_name } : {}) })

// A walk, train or taxi. Without `item` or `to` it asks for a new one. `item` is a saved one with
// its own row, and `to` is an event that has the way there saved on itself.
export function TravelSheet({ view, item, to, part = 'event', from, onClose }: { view: TripView; item?: Item; to?: Item; part?: WayPart; from?: Stop; onClose: () => void }) {
  // The latest copy of each, or nothing once it is deleted.
  const own = view.items.find((i) => i.id === item?.id)
  const event = view.items.find((i) => i.id === to?.id)
  const day = (part === 'checkout' ? to?.end_day : undefined) ?? item?.day ?? to?.day ?? view.day
  const { items, flights, cities, canEdit } = view
  const plan = useMemo(() => buildSchedule({ days: [day], items, flights, cities }).find((d) => d.day === day)!, [day, items, flights, cities])
  return own || event ? <Saved key={day} view={view} item={own ? plan.entries.flatMap((e) => (e.type === 'item' && e.item.id === own.id ? [e.item] : []))[0] ?? own : event!} own={Boolean(own)} part={part} start={from} plan={plan} onClose={onClose} />
    : canEdit && !item && !to ? <New view={view} plan={plan} onClose={onClose} /> : null
}

// It follows that event, also when a plan B takes the event off the day.
function behind(view: TripView, id: string | undefined) {
  const event = view.items.find((i) => i.id === id)
  return { after_item_id: event?.id ?? null, ...(event?.fork_id ? { fork_id: event.fork_id, fork_branch: event.fork_branch } : {}) }
}

type Plan = ReturnType<typeof buildSchedule>[number]

function New({ view, plan, onClose }: { view: TripView; plan: Plan; onClose: () => void }) {
  const { busy, error, save } = useSave()
  const groups = useRows<OptionGroup>(view.trip.id, 'option_groups', '*', 'title')
  const afters = aftersOn(plan)
  const [mode, setMode] = useState<TravelMode>('walk')
  const [after, setAfter] = useState(afters.at(-1)?.key ?? START)
  const [picked, setPicked] = useState<string>()
  const [found, setFound] = useState<Spot>()
  const spots = [...(found ? [found] : []), ...spotsOn(plan, after)]
  const where = picked && (picked === OTHER || spots.some((s) => s.key === picked)) ? picked : spots[0]?.key ?? OTHER
  const spot = spots.find((s) => s.key === where)

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!spot) return
    const { flight } = spot
    const group = flight && groups.rows?.find((g) => g.flight_item_id === flight.item_id && g.leg === 'to_airport')
    if (await save(async () => {
      // The way to a flight is an airport ride, so it knows when to leave.
      if (flight && !group?.chosen_item_id) return addRide({ view, flight, end: 'to_airport', group, mode, place: ridePlace(view.items, flight, 'to_airport', group) })
      const next = nextAfter(plan, after)
      // A train keeps its own entry, since it often has a ticket.
      if (next && next.id === spot.item?.id && !next.travel_mode && mode !== 'train') return supabase.from('items').update({ travel_mode: mode, travel_minutes: null, travel_note: null }).eq('id', next.id)
      return supabase.from('items').insert({
        trip_id: view.trip.id, kind: 'transport', title: travelTitle(mode, spot.title, isBack(plan, spot, after)).slice(0, 200), day: plan.day, travel_mode: mode, ...place(spot),
        ...behind(view, afters.find((a) => a.key === after)?.id), position: placeAfter(plan, after),
      })
    })) { onClose(); void view.reload() }
  }
  return (
    <Sheet title="Add travel" onClose={onClose}>
      <form onSubmit={(e) => void add(e)}>
        <Pick label="How" value={mode} disabled={busy} options={modeOptions()} onChange={(m) => setMode(m as TravelMode)} />
        <Pick label="Where to" value={where} disabled={busy} options={whereOptions(spots)} onChange={setPicked} />
        {where === OTHER && <Finder view={view} onFound={(s) => { setFound(s); setPicked(FOUND) }} />}
        {afters.length > 0 && <Pick label="After" value={after} disabled={busy} options={[[START, 'Start of the day'], ...afters.map((a) => [a.key, a.title] as const)]} onChange={setAfter} />}
        {error && <p role="alert" className="error">{error}</p>}
        <Actions><button className="primary" disabled={busy || !spot || Boolean(spot.flight && !groups.rows)}>{busy ? 'Saving…' : addMode(mode)}</button></Actions>
      </form>
    </Sheet>
  )
}

const whereOptions = (spots: Spot[]) => [
  ...spots.map((s) => [s.key, s.note ? `${s.title}, ${s.note}` : s.title, s.title] as const),
  [OTHER, 'Another place'] as const,
]

export const Finder = ({ view, onFound }: { view: TripView; onFound: (spot: Spot) => void }) => (
  <PlacePicker near={nearOn(view.day, view.items, view.cities)} city={cityFor(view.day, view.cities)} onPick={(p) => {
    // A pasted link can come with only a name, and the search for it follows.
    if ((p.lat !== undefined && p.lng !== undefined) || (p.address && !p.url)) onFound({ key: FOUND, title: (p.title || p.address || 'Pinned spot').slice(0, 150), address: p.address?.slice(0, 300) ?? null, lat: p.lat ?? null, lng: p.lng ?? null })
  }} />
)

function Saved({ view, item, own, part, start, plan, onClose }: { view: TripView; item: Item; own: boolean; part: WayPart; start?: Stop; plan: Plan; onClose: () => void }) {
  const { busy, error, save } = useSave()
  const [finding, setFinding] = useState(false)
  const from = start ?? wayTo(plan, rowKey(item, part)).from
  // Where that is, for an event with places inside.
  const goal = part === 'event' ? entrance(item) : item
  // A bag drop or a check-out goes to its stay and nowhere else.
  const free = usesMode(item, part)
  const picked = free ? item.travel_mode : item.ways?.[part]?.mode
  const mode = picked ?? likelyMode(from && locate(from), locate(goal))
  const about = wayMinutes({ ...goal, travel_mode: mode }, from, locate)
  const minutes = setMinutes(plan, item, part)
  const before = plan.entries[plan.entries.findIndex((e) => e.key === item.id) - 1]?.key
  const spots = own ? spotsOn(plan, item.id) : [{ key: item.id, title: item.title, place_name: item.place_name, address: item.address, lat: item.lat ?? null, lng: item.lng ?? null, item }, ...spotsOn(plan, item.id)]
  // A name someone wrote stays. One made from the way and the place follows both.
  const name = own ? placeIn(item.title) : item.title
  const current = own ? spots.find((s) => !s.flight && (samePlace(s, item) || (s.title === name && !item.address && !hasPosition(item)))) : spots[0]
  const title = own ? item.title : travelTitle(mode, item.title)
  // A way saved on an event has no author of its own.
  const by = own && addedBy(view, item)
  const maps = wayUrl(from, goal, mode), here = fromHere(goal, mode)

  // Saved right away, and busy until the new state is here.
  const change = (work: () => PromiseLike<{ error: unknown }>) => save(async () => {
    const result = await work()
    if (!result.error) await view.reload().catch(() => {})
    return result
  })
  const table = supabase.from('items')
  // Minutes for a walk say nothing about a taxi, so another way starts from the estimate again.
  const { [part]: _, ...otherWays } = item.ways ?? {}
  const cleared = item.ways?.[part] ? { ways: otherWays } : {}
  const pickMode = (m: TravelMode) => change(() => table.update(!free ? { ways: { ...otherWays, [part]: { mode: m } } } : {
    travel_mode: m, travel_minutes: null, ...cleared, ...(own && name ? { title: travelTitle(m, name, / back to /.test(item.title)) } : {}),
  }).eq('id', item.id))
  const pickMinutes = (value: string) => change(() => table.update({
    ...(free ? { travel_mode: mode } : {}),
    ways: value ? { ...otherWays, [part]: { ...(free ? {} : { mode }), from: startOf(plan, rowKey(item, part)), minutes: Number(value) } }
      : free ? otherWays : { ...otherWays, [part]: { mode } },
  }).eq('id', item.id))
  // Back to nothing saved. With both places known, the line then shows the estimate again.
  const none = { ...(free ? { travel_mode: null, travel_minutes: null, travel_note: null } : {}), ...cleared }
  async function go(spot: Spot) {
    setFinding(false)
    const row = { ...(item.place_name ? { place_name: null } : {}), ...place(spot), title: travelTitle(mode, spot.title, isBack(plan, spot, before)).slice(0, 200) }
    if (own) return void change(() => table.update({ ...row, travel_minutes: null, ...cleared }).eq('id', item.id))
    // It no longer leads to the event it was saved on, so it becomes an entry of its own.
    if (await change(async () => {
      const id = plan.entries.find((e) => e.key === before)
      const made = await table.insert({ trip_id: view.trip.id, kind: 'transport', day: plan.day, travel_mode: mode, ...row,
        ...behind(view, id && 'item' in id && id.type !== 'bags' ? id.item.id : id?.type === 'land' ? id.flight.item_id : undefined), position: placeAfter(plan, before) })
      return made.error ? made : supabase.from('items').update(none).eq('id', item.id)
    })) onClose()
  }
  async function remove() {
    if (await save(() => own ? table.delete().eq('id', item.id) : table.update(none).eq('id', item.id))) { onClose(); void view.reload() }
  }
  const where = finding ? OTHER : current?.key ?? 'saved'
  return (
    <Sheet title={title} onClose={onClose}>
      {by && <p className="under">{by}</p>}
      <Pick label="How" value={picked ?? (own ? '' : mode)} disabled={busy || !view.canEdit} options={modeOptions(picked)} onChange={(m) => void pickMode(m as TravelMode)} />
      <Pick label="Est. travel time" value={minutes === null ? '' : String(minutes)} disabled={busy || !view.canEdit} onChange={(m) => void pickMinutes(m)}
        options={[['', about === null ? 'Not set' : `About ${length(about)}`], ...TIMES.map((m) => [String(m), length(m)] as const)]} />
      {free && <Pick label="Where to" value={where} disabled={busy || !view.canEdit} options={[...(current ? [] : [['saved', name ?? item.address ?? 'Not set'] as const]), ...whereOptions(spots.filter((s) => !s.flight))]}
        onChange={(key) => { const spot = spots.find((s) => s.key === key); if (key === OTHER) setFinding(true); else if (spot && key !== where) void go(spot); else setFinding(false) }} />}
      {finding && <Finder view={view} onFound={(s) => void go(s)} />}
      {own && <ItemLines item={item} view={view} />}
      {!maps && <p className="hint">{own ? 'Pick a place so Google Maps can find the way.' : `${item.title} has no address yet, so Google Maps can't find it.`}</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {own && <ItemBits item={item} view={view} />}
      <Actions>
        {maps ? <a className="button primary" href={maps} target="_blank" rel="noopener noreferrer">{maps === here ? 'Directions' : 'Route'}</a>
          : !own && view.canEdit && <button className="primary" onClick={() => view.open({ sheet: 'item', kind: item.kind, item })}>Add address</button>}
        {here && here !== maps && <a className="button" href={here} target="_blank" rel="noopener noreferrer">From here</a>}
        {view.canEdit && (own || (free ? picked : item.ways?.[part])) && <Delete {...(!own && about !== null ? { label: 'Reset', sure: 'Reset?' } : {})} disabled={busy} onDelete={() => void remove()} />}
      </Actions>
    </Sheet>
  )
}
