import { useState, type FormEvent } from 'react'
import { Actions, Delete, Line, Lines, Pick, TextButton } from '../Form'
import { Badge, Icon } from '../Icon'
import { Sheet } from '../Sheet'
import { supabase, type Item } from '../supabase'
import { clock, longDay } from '../time'
import { useSave } from '../tools/live'
import { isHeld } from './backups'
import { eventIcon } from './eventIcons'
import { heldWhy } from './held'
import { inWords, otherPlan, planOf, replaceable, type Branch, type Fork } from './forks'
import { HeldWarning, ReasonPick } from './BackupList'
import type { TripView } from './view'
import './backups.css'

const names = (items: Item[]) => items.map((i) => i.title).join(', ')

// Where the day splits. It sits in the itinerary just before the events it can swap out.
export const ForkRow = ({ fork, onOpen }: { fork: Fork; onOpen: () => void }) => (
  <button className="stophead forkrow" onClick={onOpen}>
    <Badge name="fork" />
    <span className="name"><span>{fork.plan === 'A' ? `Plan B${inWords(fork.reason)}` : 'Plan B is on'}</span></span>
    <span className="when">{fork.plan === 'A' ? 'Switch' : 'Switch back'}</span>
  </button>
)

// Both plans to look at, and one button to switch. Looking changes nothing for anyone.
export function ForkSheet({ fork, view, onClose }: { fork: Fork; view: TripView; onClose: () => void }) {
  const { busy, error, save } = useSave()
  const [shown, setShown] = useState<Branch>(otherPlan(fork.plan))
  const [warning, setWarning] = useState('')
  const events = planOf(fork, shown, view.items)
  const table = () => supabase.from('forks')
  const done = () => { void view.forks.reload(); void view.reload() }

  async function turnOn() {
    setWarning('')
    if (await save(() => table().update({ plan: shown }).eq('id', fork.id))) { done(); onClose() }
  }
  // Nothing here cancels a booking, so say so before leaving one behind.
  async function ask() {
    let why = ''
    await save(async () => { why = await heldWhy(planOf(fork, otherPlan(shown), view.items), view); return { error: null } })
    if (why) setWarning(why)
    else await turnOn()
  }
  const setReason = async (reason: string) => { if (await save(() => table().update({ reason: reason || null }).eq('id', fork.id))) done() }
  const remove = async () => { if (await save(() => table().delete().eq('id', fork.id))) { done(); onClose() } }

  return (
    <Sheet title={`Plan ${shown}`} onClose={onClose}>
      <p className="lead">{longDay(fork.day)}{!view.canEdit && fork.reason ? `. Plan B${inWords(fork.reason)}.` : ''}</p>
      <div className="plans" role="group" aria-label="Look at a plan">{(['A', 'B'] as const).map((b) => (
        <button key={b} type="button" aria-pressed={shown === b} onClick={() => { setShown(b); setWarning('') }}>Plan {b}{fork.plan === b && <small>On now</small>}</button>))}</div>
      <Lines>{events.map((i) => <Line key={i.id} badge={eventIcon(i)} title={i.title} note={isHeld(i) ? 'Booked' : null} value={clock(i.start_time)} onClick={() => view.open({ sheet: 'event', id: i.id })} />)}</Lines>
      {!events.length && <p className="hint">Nothing in plan {shown} yet. {view.canEdit && 'Add as many events as you like.'}</p>}
      {view.canEdit && <>
        <TextButton onClick={() => { view.pickDay(fork.day); view.open({ sheet: 'add', fork: { fork_id: fork.id, fork_branch: shown } }) }}>Add to plan {shown}</TextButton>
        {shown === 'B' && <ReasonPick label="Use plan B" value={fork.reason ?? ''} disabled={busy} onChange={(r) => void setReason(r)} />}
        {warning ? <HeldWarning why={warning} what="Switching" busy={busy} go="Switch anyway" onGo={() => void turnOn()} stay="Don't switch" onStay={() => setWarning('')} />
          : <Actions>{fork.plan === shown ? <button type="button" className="primary" disabled><Icon name="check" />Plan {shown} is on</button>
            : <button type="button" className="primary" disabled={busy || !events.length} onClick={() => void ask()}>Switch to plan {shown}</button>}
            <Delete label="Remove" sure={`Keep only plan ${fork.plan}?`} disabled={busy} onDelete={() => void remove()} /></Actions>}
      </>}
      {error && <p role="alert" className="error">{error}</p>}
    </Sheet>
  )
}

// Starts a plan B from one event on. What it replaces is picked by where it ends.
export function NewFork({ event, view, onClose, onSaved }: { event: Item; view: TripView; onClose: () => void; onSaved: (id: string) => void }) {
  const { busy, error, save } = useSave()
  const [until, setUntil] = useState('')
  const [reason, setReason] = useState('')
  const rest = replaceable(event, view.items)
  const at = rest.findIndex((i) => i.id === until)
  const out = at < 0 ? rest : rest.slice(0, at)

  async function submit(e: FormEvent) {
    e.preventDefault()
    let id = ''
    if (await save(async () => {
      const made = await supabase.rpc('start_fork', { p_trip: view.trip.id, p_day: event.day, p_items: out.map((i) => i.id), p_reason: reason })
      id = made.data as string
      return made
    }, "Couldn't save. If someone else just changed this day, look at it again first.")) onSaved(id)
  }
  return (
    <Sheet title="Plan B" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <p className="lead">Instead of {names(out)}.</p>
        <ReasonPick label="Use it" value={reason} onChange={setReason} />
        <Pick label="Until" value={until || 'end'} onChange={(v) => setUntil(v === 'end' ? '' : v)}
          options={[...rest.slice(1).map((i) => [i.id, i.title] as const), ['end', 'End of the day']]} />
        {error && <p role="alert" className="error">{error}</p>}
        <Actions><button className="primary" disabled={busy || !out.length}>{busy ? 'Saving…' : 'Start plan B'}</button></Actions>
      </form>
    </Sheet>
  )
}
