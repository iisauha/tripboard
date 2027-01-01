import { useState, type FormEvent } from 'react'
import { Actions, Ask, Chosen, Delete, NameRow, Pick, PickTime, SelectPill, TimePill, doneOnReturn, type Options } from './Form'
import { FindPlace, type Found } from './maps/FindPlace'
import { cityFor, nearOn } from './maps/near'
import { fullAddress } from './maps/routes'
import { kindNames } from './kinds'
import type { City } from './places/cities'
import { Sheet } from './Sheet'
import { clock, dayAndDate } from './time'
import { supabase, type Item, type Kind, type Trip } from './supabase'
import { ReasonPick } from './trip/BackupList'
import { isBackup } from './trip/backups'
import { eventIcon } from './trip/eventIcons'
import { positionAfter, sortDay } from './trip/order'
import { isTravel } from './trip/schedule'
import type { InFork } from './trip/view'

const asks: Partial<Record<Kind, string>> = { food: 'Restaurant, or paste a link', lodging: 'Hotel, or paste a link', note: 'What to remember' }
const MAX_LINKS = 11 // One main link plus ten more.
const hm = (t: string | null | undefined) => t?.slice(0, 5) ?? ''
type Props = { trip: Trip; items: Item[]; cities: City[]; days: string[]; item?: Item; fork?: InFork; extra?: string; kind: Kind; day: string; canEdit: boolean; onClose: () => void; onSaved: () => void }

// Adds or edits one event: which place, which day, what time. Everything else an event can
// have is added from its own popup, so saving here writes only the fields shown here.
export function ItemForm({ trip, items, cities, days, item, fork, extra, kind: newKind, day: openDay, canEdit, onClose, onSaved }: Props) {
  const kind = item?.kind ?? newKind
  const stay = kind === 'lodging'
  const backup = Boolean(item && isBackup(item))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [finding, setFinding] = useState(!item)
  const [place, setPlace] = useState<Found>({ title: item?.place_name || item?.title || '', address: item?.address ?? undefined, lat: item?.lat ?? undefined, lng: item?.lng ?? undefined })
  // What the event is called. It starts as the place's own name.
  const [name, setName] = useState(item?.title ?? '')
  const placed = Boolean(place.address) || place.lat !== undefined
  const [moved, setMoved] = useState(false) // Another place was chosen, not only another name.
  const [day, setDay] = useState(item ? item.day ?? '' : extra ? '' : openDay)
  // The day it is an idea for while it is not on the itinerary. Taken off a day, it stays with that day.
  const [extraDay, setExtraDay] = useState(item ? item.extra_day ?? item.day ?? '' : extra ?? '')
  const idea = !day && !stay && !backup
  const [time, setTime] = useState(hm(item?.start_time))
  const [endDay, setEndDay] = useState(item?.end_day ?? '')
  const [end, setEnd] = useState(hm(item?.end_time))
  const [bags, setBags] = useState(hm(item?.bags_time))
  const [after, setAfter] = useState<string | null>(null) // null until it is picked
  const [reason, setReason] = useState(item?.backup_reason ?? '')

  // An extra is looked for around the day it was added from.
  const around = day || extraDay
  // Something added outside the trip's dates, such as the night before, keeps its day.
  const daysFrom = (list: string[], none: string): Options => [['', none], ...[...new Set(list)].filter(Boolean).sort().map((d) => [d, dayAndDate(d)] as const)]
  const sameDay = (i: Item) => i.day === day && i.plan === (item?.plan ?? 'A')
  const others = sortDay(items.filter((i) => sameDay(i) && i.id !== item?.id && !isTravel(i))) // travel follows its own event
  const placeable = Boolean(day) && !time && !stay && others.length > 0
  // Start from where it already sits, or the end of the day.
  const currentAfter = () => {
    if (!item || !sameDay(item)) return others.at(-1)?.id ?? ''
    const sorted = sortDay(items.filter((i) => sameDay(i) && (i.id === item.id || !isTravel(i))))
    return sorted[sorted.findIndex((i) => i.id === item.id) - 1]?.id ?? ''
  }

  function changeDay(next: string) {
    setDay(next)
    setAfter(null)
    if (!next || endDay <= next) setEndDay('')
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!stay && time && end === time) return setError('It ends when it starts. Check the times.')
    if (stay && bags && time && bags >= time) return setError('Dropping bags comes before check-in. Check the times.')
    const saved = item ? [item.url, ...(item.links ?? [])].filter((u): u is string => Boolean(u)) : []
    const links = place.url && !saved.includes(place.url) && saved.length < MAX_LINKS ? [...saved, place.url] : saved
    const title = (placed && name.trim()) || place.title
    const renamed = placed && title !== place.title
    const row = {
      title, ...(renamed || item?.place_name ? { place_name: renamed ? place.title : null } : {}), day: day || null, start_time: time || null,
      end_time: stay ? (endDay && end) || null : (time && end) || null,
      ...(stay ? { end_day: endDay || null } : {}),
      ...(idea ? { extra_day: extraDay || null } : item?.extra_day ? { extra_day: null } : {}),
      ...(stay && bags !== hm(item?.bags_time) ? { bags_time: bags || null } : {}),
      position: day && !time ? positionAfter(others, after ?? currentAfter()) : item?.position ?? 0,
      ...(!item || moved ? { address: place.address ?? null, lat: place.lat ?? null, lng: place.lng ?? null } : {}),
      ...(renamed && place.address ? { address: fullAddress(place.title, place.address) } : {}),
      ...(place.url ? { url: links[0] ?? null, links: links.slice(1) } : {}),
      ...(backup ? { backup_reason: reason.trim() || null } : {}),
      // With a day of its own it's no longer a backup.
      ...(backup && day ? { option_group_id: null } : {}),
    }
    setBusy(true)
    setError('')
    const { error } = item
      ? await supabase.from('items').update(row).eq('id', item.id)
      : await supabase.from('items').insert({ ...row, ...(day === openDay ? fork : {}), kind, trip_id: trip.id })
    setBusy(false)
    if (error) return setError("Couldn't save. Check your connection, then try again.")
    onSaved()
  }

  async function remove() {
    setBusy(true)
    const { error } = await supabase.from('items').delete().eq('id', item!.id)
    setBusy(false)
    if (error) return setError("Couldn't delete it. Try again.")
    onSaved()
  }

  const heading = `${item ? 'Edit' : 'Add'} ${kindNames[kind].toLowerCase()}`
  return (
    <Sheet title={heading} onClose={onClose}>
      {finding ? <FindPlace start={place.title} icon={kind === 'note' ? 'note' : 'pin'} placeholder={asks[kind] ?? 'Place, or paste a link'} keep={place.address ?? (place.lat === undefined ? undefined : 'the same place')} search={kind !== 'note'}
        near={nearOn(around, items, cities)} city={cityFor(around, cities)}
        onFound={(found, renamed) => {
          // A name someone chose stays when the place changes. The place's own name doesn't.
          const chosen = placed ? name.trim() && name !== place.title : item && name
          const real = Boolean(found.address) || found.lat !== undefined
          setName(!renamed && real && chosen ? name : found.title)
          setPlace((old) => (renamed ? { ...old, url: found.url ?? old.url } : { ...found, url: found.url ?? old.url }))
          if (!renamed) setMoved(true)
          setFinding(false)
        }} />
      : <form onSubmit={(e) => void save(e)} onKeyDown={doneOnReturn}>
        <fieldset className="bare" disabled={!canEdit || busy}>
          <Chosen icon={item ? eventIcon(item) : kind} title={place.title} note={place.address} onChange={canEdit ? () => setFinding(true) : undefined} />
          {placed && <NameRow value={name} place={place.title} onChange={setName} />}
          {stay ? <>
            <Ask label="Check in"><SelectPill label="Check in" value={day} options={daysFrom([...days, day], 'Not sure yet')} onChange={changeDay} />
              <TimePill label="Check-in time" value={time} onChange={setTime} /></Ask>
            <PickTime label="Drop bags early" value={bags} empty="Not set" disabled={!day} onChange={setBags} />
            <Ask label="Check out"><SelectPill label="Check out" value={endDay} disabled={!day} options={daysFrom([...days.filter((d) => d > day), endDay], 'Not set')} onChange={setEndDay} />
              <TimePill label="Check-out time" value={end} disabled={!endDay} onChange={setEnd} /></Ask>
          </> : <>
            <Pick label="Day" value={day} options={daysFrom([...days, day], 'None, in Extras')} onChange={changeDay} />
            {idea ? <Pick label="Extra for" value={extraDay} options={daysFrom([...days, extraDay], 'Any day')} onChange={setExtraDay} />
              : <PickTime label={item ? 'Starts' : 'Time'} value={time} onChange={setTime} />}
            {item && !idea && time && <Ask label={end && end < time ? 'Ends the next day' : 'Ends'}><TimePill label="Ends" value={end} empty="Not set" onChange={setEnd} /></Ask>}
            {item && placeable && <Pick label="After" value={after ?? currentAfter()} onChange={setAfter}
              options={[['', 'First thing'], ...others.map((i) => [i.id, `${i.start_time ? `${clock(i.start_time)} ` : ''}${i.title}`, i.title] as const)]} />}
          </>}
          {backup && <ReasonPick label="Use it" value={reason} onChange={setReason} />}
        </fieldset>
        {error && <p role="alert" className="error">{error}</p>}
        {canEdit && <Actions>
          <button className="primary" disabled={busy}>{busy ? 'Saving…' : item ? 'Save' : heading}</button>
          {item && <Delete disabled={busy} onDelete={() => void remove()} />}
        </Actions>}
      </form>}
    </Sheet>
  )
}
