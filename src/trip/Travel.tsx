import { useRef, type FormEvent } from 'react'
import { supabase, type Item, type TravelMode } from '../supabase'
import { field, useSave } from '../tools/live'
import { Choice, More, useChoice } from './Choice'
import { travelModes, travelTo, type Way } from './Timeline'
import type { TripView } from './view'

// How to get to an event from the one before it.
export function Travel({ item, way, view }: { item: Item; way: Way; view: TripView }) {
  const { busy, error, save: write } = useSave()
  const [how, setHow] = useChoice(item.travel_mode ?? '')
  // The minutes belong to the way they were typed for, so 20 minutes on foot never turns into
  // 20 by taxi. Going back to it brings them back.
  const minutes = useRef(new Map<string, number | null>())
  const travel = travelTo(item, way)
  const save = (changes: Partial<Item>) => write(async () => {
    const result = await supabase.from('items').update(changes).eq('id', item.id)
    if (!result.error) await view.reload().catch(() => {})
    return result
  })

  async function pick(mode: string) {
    const old = item.travel_mode ?? ''
    minutes.current.set(old, item.travel_minutes)
    setHow(mode)
    const saved = await save({
      travel_mode: (mode || null) as TravelMode | null, travel_minutes: old ? minutes.current.get(mode) ?? null : item.travel_minutes,
    })
    if (!saved) setHow(null)
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    await save({
      travel_minutes: field(f, 'minutes') ? Number(field(f, 'minutes')) : null, travel_note: field(f, 'note') || null,
    })
  }

  return (
    <section className="travel" aria-label="Getting there">
      <div className="going">
        <Choice label="By" value={how} disabled={busy || !view.canEdit} onChange={(v) => void pick(v)}>
          <option value="">Not decided</option>
          {travelModes.map(([m, label]) => <option key={m} value={m}>{label}</option>)}
        </Choice>
        {way.from && <p className="toward"><span>From</span><b>{way.from.title}</b></p>}
      </div>
      {travel && <div className="waylinks">
        {travel.short > 0 && <b className="bad">{travel.short} min short of what this needs.</b>}
        {travel.text && <span>{travel.text}</span>}
        {travel.directions && <a href={travel.directions} target="_blank" rel="noopener noreferrer">Google Maps</a>}
        {travel.note && <span>{travel.note}</span>}
      </div>}
      {error && <p role="alert" className="error">{error}</p>}
      {view.canEdit && <More label="Travel time and note">
        <form key={`${item.travel_mode} ${item.travel_minutes}`} onSubmit={(e) => void submit(e)}>
          <fieldset disabled={busy}>
            <label className="wide">Minutes<input name="minutes" type="number" inputMode="numeric" min="0" max="2880" step="1" defaultValue={item.travel_minutes ?? ''} /></label>
            <label className="wide">Travel note<input name="note" maxLength={200} defaultValue={item.travel_note ?? ''} /></label>
          </fieldset>
          <div className="actions"><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></div>
        </form>
      </More>}
    </section>
  )
}
