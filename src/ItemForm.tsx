import { useState, type FormEvent } from 'react'
import { Sheet } from './Sheet'
import { longDay } from './time'
import { supabase, type Item, type Kind, type Trip } from './supabase'

const kinds: [Kind, string][] = [['activity', 'Activity'], ['food', 'Food'], ['lodging', 'Stay'], ['transport', 'Transport'], ['note', 'Note']]
type Props = { trip: Trip; days: string[]; item?: Item; kind: Kind; day: string; canEdit: boolean; onClose: () => void; onSaved: () => void }

export function ItemForm({ trip, days, item, kind, day, canEdit, onClose, onSaved }: Props) {
  const isFlight = item?.kind === 'flight'
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const text = (k: string) => String(f.get(k) ?? '').trim() || null
    const cost = text('cost')
    const link = text('url')
    const row = {
      // A flight's day and time come from the flight itself.
      ...(isFlight ? {} : { kind: text('kind'), day: text('day'), start_time: text('time') }),
      title: text('title'), status: text('status'),
      plan: text('plan'), address: text('address'), notes: text('notes'),
      url: link && !/^https?:\/\//i.test(link) ? `https://${link}` : link,
      cost_per_person: cost ? Number(cost) : null, currency: cost ? text('currency')?.toUpperCase() : null,
    }
    setBusy(true)
    const { error } = item
      ? await supabase.from('items').update(row).eq('id', item.id)
      : await supabase.from('items').insert({ ...row, trip_id: trip.id })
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

  return (
    <Sheet title={item ? item.title : kind === 'lodging' ? 'Add a stay' : 'Add to the trip'} onClose={onClose}>
      <form onSubmit={(e) => void save(e)}>
        <fieldset disabled={!canEdit || busy}>
          <label className="wide">Name<input name="title" required maxLength={200} defaultValue={item?.title} /></label>
          {!isFlight && <label>Type<select name="kind" defaultValue={item?.kind ?? kind}>{kinds.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>}
          <label>Status<select name="status" defaultValue={item?.status ?? 'idea'}>
            <option value="idea">Idea</option><option value="to_book">Needs booking</option>
            <option value="booked">Booked</option><option value="done">Done</option></select></label>
          {!isFlight && <><label>Day<select name="day" defaultValue={item ? item.day ?? '' : day}>
            <option value="">Not sure yet</option>{days.map((d) => <option key={d} value={d}>{longDay(d)}</option>)}</select></label>
          <label>Time<input name="time" type="time" defaultValue={item?.start_time?.slice(0, 5)} /></label></>}
          <label>Cost per person<input name="cost" type="number" inputMode="decimal" min="0" max="99999999" step="0.01" defaultValue={item?.cost_per_person ?? ''} /></label>
          <label>Currency<input name="currency" pattern="[A-Za-z]{3}" title="Three letters, such as EUR" required defaultValue={item?.currency ?? trip.home_currency} /></label>
          <label className="wide">Plan<select name="plan" defaultValue={item?.plan ?? 'A'}>
            <option value="A">Plan A: what we intend to do</option><option value="B">Plan B: if we're tired or it rains</option></select></label>
          <label className="wide">Address<input name="address" maxLength={300} defaultValue={item?.address ?? ''} /></label>
          <label className="wide">Link<input name="url" inputMode="url" maxLength={1990} defaultValue={item?.url ?? ''} /></label>
          <label className="wide">Notes<textarea name="notes" rows={3} maxLength={5000} defaultValue={item?.notes ?? ''} /></label>
        </fieldset>
        {error && <p role="alert" className="error">{error}</p>}
        {canEdit && <div className="actions">
          <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          {item && <button type="button" className="danger" disabled={busy} onClick={() => void remove()}>{confirming ? 'Tap again to delete' : 'Delete'}</button>}
        </div>}
      </form>
    </Sheet>
  )
}
