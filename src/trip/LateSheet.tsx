import { useState } from 'react'
import { Actions, Ask, TimePill } from '../Form'
import { Icon } from '../Icon'
import { Sheet } from '../Sheet'
import { supabase } from '../supabase'
import { clock } from '../time'
import { useSave } from '../tools/live'
import { hasFile } from './details'
import { lateChanges, movedBy, runLate, undoTimes, type Later, type Moved } from './late'
import { buildSchedule } from './schedule'
import { rowOf } from './ScheduleDay'
import { length } from './Timeline'
import type { TripView } from './view'
import './late.css'

const hm = (t: string | null) => t?.slice(0, 5) ?? ''
const changed = "Couldn't save. If someone else just changed this day, look at it again first."
const send = (view: TripView, day: string, changes: unknown[]) => supabase.rpc('reorder_day', { p_trip: view.trip.id, p_day: day, p_changes: changes })

// What really happened to one event, and what that does to the rest of its day. Everything
// that will move is listed before it is saved, because the whole trip shares these times.
export function LateSheet({ id, view, onClose }: { id: string; view: TripView; onClose: () => void }) {
  const event = view.items.find((i) => i.id === id)
  const [start, setStart] = useState(hm(event?.start_time ?? null))
  const [end, setEnd] = useState(hm(event?.end_time ?? null))
  const [locks, setLocks] = useState(new Map<string, boolean>())
  const { busy, error, save } = useSave()
  if (!event?.day) return null
  const { day } = event
  const d = buildSchedule({ days: [day], items: view.items, flights: view.flights, cities: view.cities }).find((x) => x.day === day)!
  const plan = runLate({ day: d, id, start, end, locks, tickets: (x) => hasFile(x, view.documents.rows) })
  const same = start === hm(event.start_time) && end === hm(event.end_time)
  const bad = Boolean(end) && end === start

  // An event keeps its length until someone says when it ended.
  function changeStart(next: string) {
    setStart(next)
    if (!next || !end || !start) return
    const at = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
    const to = (at(end) + at(next) - at(start) + 1440) % 1440
    setEnd(`${String(Math.floor(to / 60)).padStart(2, '0')}:${String(to % 60).padStart(2, '0')}`)
  }
  async function apply(alone: boolean) {
    const changes = lateChanges(event!, plan!, view.items, locks, alone)
    const moved = movedBy(day, view.items, changes)
    if (!await save(() => send(view, day, changes), changed)) return
    await view.reload()
    view.setMoved(moved)
    onClose()
  }

  const shown = same || bad || !plan ? [] : plan.later
  return (
    <Sheet title="Running late or early" onClose={onClose}>
      <p className="under"><span>{event.title}</span></p>
      <Ask label="Started"><TimePill label="Started" value={start} disabled={busy} onChange={changeStart} /></Ask>
      <Ask label={end && end < start ? 'Ended the next day' : 'Ended'}><TimePill label="Ended" value={end} empty="Not set" disabled={busy} onChange={setEnd} /></Ask>
      {shown.length > 0 && <>
        <ul className="lines later" aria-label="Later that day">{shown.map((l) => <LaterRow key={l.entry.key} later={l} title={rowOf(l.entry, d).title} disabled={busy}
          onLock={(on) => setLocks(new Map(locks).set(l.entry.item.id, on))} />)}</ul>
        <p className="hint">{plan!.rest && 'Everything after that stays the same. '}{shown.some((l) => l.keeps !== 'always') && 'Tap a time to lock it or let it move.'}</p>
      </>}
      {(bad || error) && <p role="alert" className="error">{bad ? 'It ends when it starts. Check the times.' : error}</p>}
      <Actions>
        <button className="primary" disabled={busy || same || bad || !plan} onClick={() => void apply(false)}>{busy ? 'Saving…' : 'Save new times'}</button>
        {!same && !bad && Boolean(plan?.changes.length) && <button disabled={busy} onClick={() => void apply(true)}>Only this one</button>}
      </Actions>
    </Sheet>
  )
}

function LaterRow({ later: l, title, disabled, onLock }: { later: Later; title: string; disabled: boolean; onLock: (on: boolean) => void }) {
  const late = l.late !== undefined
  const note = late ? `${l.by ? `Airport by ${clock(l.by)}, ` : ''}${l.late ? `${l.by ? '' : "You'd be "}${length(l.late!)} late` : 'Starts at the same time'}`
    : l.midnight ? "Can't move past midnight" : l.keeps ? 'Keeps its time' : l.was === l.now ? 'Not affected' : `Was ${clock(l.was)}`
  const inside = <>{clock(l.now)}<Icon name="lock" /></>
  return <li><div><span className="name">{title}<small className={late ? 'late' : undefined}>{note}</small></span>
    {l.keeps === 'always' ? <span className="locktime">{inside}</span>
      : <button type="button" className="pill locktime" aria-pressed={l.keeps} aria-label={`Keep ${title} at its time, ${clock(l.now)}`} disabled={disabled} onClick={() => onLock(!l.keeps)}>{inside}</button>}</div></li>
}

// One line above the day after its times moved, until someone goes to another day.
export function UndoTimes({ moved, view }: { moved: Moved; view: TripView }) {
  const { busy, error, setError, save } = useSave()
  async function undo() {
    const changes = undoTimes(moved, view.items)
    if (!changes) return setError('These times were changed again since, so they stay as they are.')
    if (!await save(() => send(view, moved.day, changes), changed)) return
    await view.reload()
    view.setMoved(null)
  }
  return <>
    <p role="status" className="undotimes"><span>New times saved</span><button type="button" className="more" disabled={busy} onClick={() => void undo()}>{busy ? 'Undoing…' : 'Undo'}</button></p>
    {error && <p role="alert" className="error">{error}</p>}
  </>
}
