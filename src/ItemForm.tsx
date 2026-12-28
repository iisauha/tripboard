import { useState, type FormEvent, type KeyboardEvent } from 'react'
import { PlacePicker, type Picked } from './maps/PlacePicker'
import { hasPosition } from './maps/routes'
import { Icon } from './Icon'
import { Part, Sheet } from './Sheet'
import { clock, dayAndDate } from './time'
import { supabase, type Item, type Kind, type Trip } from './supabase'
import { withScheme } from './trip/links'
import { ReasonPick } from './trip/BackupList'
import { isBackup } from './trip/backups'
import { positionAfter, sortDay } from './trip/order'
import { modeOptions } from './trip/modes'
import type { InFork, TripView } from './trip/view'
import { AttachmentsSection } from './tools/Attachments'
import { Bookings } from './tools/Bookings'
import { ItemCity } from './tools/IdeasCard'

const kinds: [Kind, string][] = [['activity', 'Activity'], ['food', 'Food'], ['lodging', 'Stay'], ['transport', 'Transport'], ['note', 'Note']]
const names: Partial<Record<Kind, string>> = { activity: 'an activity', food: 'food', lodging: 'a stay', transport: 'transport', note: 'a note' }
const MAX_LINKS = 11 // One main link plus ten more.
type Props = { view: TripView; trip: Trip; items: Item[]; days: string[]; item?: Item; fork?: InFork; kind: Kind; day: string; canEdit: boolean; onClose: () => void; onSaved: () => void }

const hm = (t: string | null | undefined) => t?.slice(0, 5) ?? ''

export function ItemForm({ view, trip, items, days, item, fork, kind, day: openDay, canEdit, onClose, onSaved }: Props) {
  const isFlight = item?.kind === 'flight'
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [day, setDay] = useState(item ? item.day ?? '' : openDay)
  const [time, setTime] = useState(hm(item?.start_time))
  const [type, setType] = useState<Kind>(item?.kind ?? kind)
  const [endDay, setEndDay] = useState(item?.end_day ?? '')
  const [end, setEnd] = useState(hm(item?.end_time))
  const [plan, setPlan] = useState(item?.plan ?? 'A')
  const backup = Boolean(item && isBackup(item))
  const [reason, setReason] = useState(item?.backup_reason ?? '')
  const [title, setTitle] = useState(item?.title ?? '')
  const [note, setNote] = useState(item?.notes ?? '')
  const [address, setAddress] = useState(item?.address ?? '')
  const [spot, setSpot] = useState({ lat: item?.lat ?? null, lng: item?.lng ?? null })
  const [links, setLinks] = useState(() => {
    const saved = item ? [item.url, ...(item.links ?? [])].filter((u): u is string => Boolean(u)) : []
    return saved.length ? saved : ['']
  })

  const stay = type === 'lodging'
  // Something added outside the trip's dates, such as a ride the night before, keeps its day.
  const choices = day && !days.includes(day) ? [day, ...days].sort() : days
  const sameDay = (i: Item) => i.day === day && i.plan === plan
  const others = sortDay(items.filter((i) => sameDay(i) && i.id !== item?.id))
  const placeable = Boolean(day) && !time && others.length > 0
  // Start from where it already sits, or the end of the day.
  const currentAfter = () => {
    if (!item || !sameDay(item)) return others.at(-1)?.id ?? ''
    const sorted = sortDay(items.filter(sameDay))
    return sorted[sorted.findIndex((i) => i.id === item.id) - 1]?.id ?? ''
  }

  // Fills in what the search found. The name field looks after the name itself.
  function pick(p: Picked) {
    if (p.address) setAddress(p.address.slice(0, 300))
    if (p.lat !== undefined && p.lng !== undefined) setSpot({ lat: p.lat, lng: p.lng })
    const { url } = p
    if (url) setLinks((old) => old.includes(url) || (old.length >= MAX_LINKS && old.at(-1)) ? old : [...old.filter(Boolean), url])
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const text = (k: string) => String(f.get(k) ?? '').trim() || null
    const cost = text('cost')
    const minutes = text('minutes')
    const [url, ...more] = links.map((l) => l.trim()).filter(Boolean).map(withScheme)
    if (stay && day && endDay && endDay <= day) return setError('Check-out has to be after check-in.')
    if (!stay && time && end === time) return setError('It ends when it starts. Check the times.')
    const row = {
      // A flight's day and time come from the flight itself.
      ...(isFlight ? {} : {
        kind: text('kind'), day: day || null, start_time: time || null, end_time: stay ? (endDay && end) || null : time ? end || null : null,
        end_day: stay && day ? endDay || null : null,
        position: placeable ? positionAfter(others, text('after') ?? '') : item?.position ?? 0,
      }),
      ...(backup ? { backup_reason: reason.trim() || null } : {}),
      // With a day of its own it's no longer a backup.
      ...(backup && day ? { option_group_id: null } : {}),
      title: title.trim(), status: text('status'), plan, optional: f.has('optional'),
      reserved_time: text('reserved'), address: address.trim() || null, notes: text('notes'),
      travel_mode: text('mode'), travel_minutes: minutes ? Number(minutes) : null, travel_note: text('travelNote'),
      url: url ?? null, links: more,
      cost_per_person: cost ? Number(cost) : null, currency: cost ? text('currency')?.toUpperCase() : null,
      ...(spot.lat !== (item?.lat ?? null) || spot.lng !== (item?.lng ?? null) ? spot : {}),
      cost_estimated: Boolean(cost) && f.has('estimated'),
    }
    setBusy(true)
    setError('')
    const { error } = item
      ? await supabase.from('items').update(row).eq('id', item.id)
      : await supabase.from('items').insert({ ...row, ...(day === openDay ? fork : {}), trip_id: trip.id })
    setBusy(false)
    if (error) return setError("Couldn't save. Check the details and your connection, then try again.")
    onSaved()
  }

  async function remove() {
    if (!confirming) return setConfirming(true)
    setBusy(true)
    const { error } = await supabase.from('items').delete().eq('id', item!.id)
    setBusy(false)
    if (error) return setError("Couldn't delete it. Try again.")
    onSaved()
  }

  // On a phone the return key puts the keyboard away. Saving takes a tap on Save.
  function done(e: KeyboardEvent) {
    if (e.key !== 'Enter' || e.defaultPrevented || !(e.target instanceof HTMLInputElement) || !matchMedia('(pointer: coarse)').matches) return
    e.preventDefault()
    e.target.blur()
  }

  // The few fields each type needs sit in view. Where one shows depends on the type, but
  // every field is always in the form, so a folded one is never lost on save.
  const timed = !stay && type !== 'note'
  const filled = Boolean(item && (item.address || item.notes || item.status !== 'idea' || item.reserved_time || item.cost_per_person || item.url
    || item.travel_mode || item.travel_minutes || item.travel_note || item.optional || item.plan === 'B' || item.end_time || (!timed && item.start_time)))
  const typePicker = <div className="wide kinds" role="radiogroup" aria-label="Type">
    {kinds.map(([k, l]) => <label key={k}><input type="radio" name="kind" value={k} checked={k === type} onChange={() => setType(k)} />
      <span className={`badge ${k}`}><Icon name={k} /></span>{l}</label>)}</div>
  const starts = <label>{stay ? 'Check in from' : 'Starts'}<input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
  const notes = <label className="wide">Notes<textarea name="notes" rows={2} maxLength={5000} placeholder="Each line becomes its own point" value={note} onChange={(e) => setNote(e.target.value)} /></label>

  return (
    <Sheet title={item ? item.title : `Add ${names[type] ?? 'to the trip'}`} onClose={onClose}>
      <form onSubmit={(e) => void save(e)} onKeyDown={done}>
        <fieldset disabled={!canEdit || busy}>
          {!item && typePicker}
          {canEdit && !isFlight ? <PlacePicker near={items.filter((i) => i.day === day).find(hasPosition) ?? items.find(hasPosition)} name={{ value: title, onChange: setTitle }} onPick={pick} />
            : <label className="wide">Name<input name="title" required maxLength={200} pattern=".*\S.*" title="A name" value={title} onChange={(e) => setTitle(e.target.value)} /></label>}

          {!isFlight && <label className={type === 'note' ? 'wide' : undefined}>{stay ? 'Check in' : 'Day'}<select value={day} onChange={(e) => setDay(e.target.value)}>
            <option value="">Not sure yet</option>{choices.map((d) => <option key={d} value={d}>{dayAndDate(d)}</option>)}</select></label>}
          {stay && <label>Check out<select value={endDay} disabled={!day} onChange={(e) => setEndDay(e.target.value)}>
            <option value="">Not set</option>{choices.filter((d) => d > day || d === endDay).map((d) => <option key={d} value={d}>{dayAndDate(d)}</option>)}</select></label>}
          {timed && !isFlight && starts}
          {type === 'note' && notes}
          {backup && <ReasonPick label="Use it" value={reason} onChange={setReason} />}

          <Part title="More details" open={filled}>
            {item && !isFlight && typePicker}
            {!timed && !isFlight && starts}
            {!isFlight && !stay && time && <label>{end && end < time ? 'Ends the next day' : 'Ends'}<input type="time" value={end} onChange={(e) => setEnd(e.target.value)} /></label>}
            {!isFlight && stay && <label>Check out by<input type="time" value={end} disabled={!day || !endDay} onChange={(e) => setEnd(e.target.value)} /></label>}
            {!isFlight && placeable && <label className="wide" key={`${day}${plan}`}>Comes after<select name="after" defaultValue={currentAfter()}>
              <option value="">First thing</option>
              {others.map((i) => <option key={i.id} value={i.id}>{i.start_time ? `${clock(i.start_time)} ` : ''}{i.title}</option>)}</select></label>}
            <label className="wide">Address<input name="address" maxLength={300} autoComplete="off" autoCorrect="off" autoCapitalize="words" spellCheck={false} enterKeyHint="done" value={address}
              onChange={(e) => { setAddress(e.target.value); setSpot({ lat: null, lng: null }) }} /></label>
            {type !== 'note' && notes}

            <label>Status<select name="status" defaultValue={item?.status ?? 'idea'}>
              <option value="idea">Planned</option><option value="to_book">Needs booking</option>
              <option value="booked">Booked</option><option value="done">Done</option></select></label>
            <label>Reserved for<input name="reserved" type="time" defaultValue={hm(item?.reserved_time)} /></label>
            <label>Cost per person<input name="cost" type="number" inputMode="decimal" min="0" max="99999999" step="0.01" defaultValue={item?.cost_per_person ?? ''} /></label>
            <label>Currency<input name="currency" pattern="[A-Za-z]{3}" title="Three letters, such as EUR" required defaultValue={item?.currency ?? trip.home_currency} /></label>
            <label className="wide check"><input type="checkbox" name="estimated" defaultChecked={item?.cost_estimated} />The cost is a rough guess</label>
            <div className="wide linklist">
              {links.map((l, n) => <label key={n}>{n ? `Link ${n + 1}` : 'Link'}<input inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="done" maxLength={1990} pattern="\S+" title="A web address without spaces"
                value={l} onChange={(e) => setLinks(links.map((x, m) => (m === n ? e.target.value : x)))} /></label>)}
              {canEdit && links.at(-1) && links.length < MAX_LINKS && <button type="button" className="more" onClick={() => setLinks([...links, ''])}>Add another link</button>}
            </div>

            <label>Getting there<select name="mode" defaultValue={item?.travel_mode ?? ''}>
              <option value="">Not set</option>{modeOptions(item?.travel_mode).map(([m, l]) => <option key={m} value={m}>{l}</option>)}</select></label>
            <label>Minutes<input name="minutes" type="number" inputMode="numeric" min="0" max="2880" step="1" defaultValue={item?.travel_minutes ?? ''} /></label>
            <label className="wide">Travel note<input name="travelNote" maxLength={200} placeholder="Leave time to explore on the way" defaultValue={item?.travel_note ?? ''} /></label>
            {item?.plan === 'B' && !item.fork_id && <label className="wide">Plan<select value={plan} onChange={(e) => setPlan(e.target.value as 'A' | 'B')}>
              <option value="A">Plan A: what we intend to do</option><option value="B">Plan B: if we're tired or it rains</option></select></label>}
            <label className="wide check"><input type="checkbox" name="optional" defaultChecked={item?.optional} />Optional, only if there's time</label>
          </Part>
        </fieldset>
        {error && <p role="alert" className="error">{error}</p>}
        {canEdit && <div className="actions">
          <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          {item && <button type="button" className="danger" disabled={busy} onClick={() => void remove()}>{confirming ? 'Tap again to delete' : 'Delete'}</button>}
        </div>}
      </form>
      {item && <AttachmentsSection itemId={item.id} view={view} />}
      {item && canEdit && <ItemCity item={item} tripId={trip.id} onChanged={view.reload} />}
      {item && <Bookings item={item} view={view} />}
    </Sheet>
  )
}
