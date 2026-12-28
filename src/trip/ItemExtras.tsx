import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Actions, Line, Lines } from '../Form'
import { Icon } from '../Icon'
import { Sheet } from '../Sheet'
import { supabase, type Item } from '../supabase'
import { AttachedFiles, AttachmentButtons, AttachmentRows } from '../tools/Attachments'
import { useSave } from '../tools/live'
import { firstLine } from './details'
import { linkName, linksOf } from './links'
import type { TripView } from './view'

// What was added to an event, one row each: its links and details, then its files last. Older
// links and notes are saved on the event itself. `before` and `children` are more rows around them.
export function ItemLines({ item, view, before, children }: { item: Item; view: TripView; before?: ReactNode; children?: ReactNode }) {
  const [reading, setReading] = useState(false)
  return <>
    <Lines>
      {before}
      <AttachmentRows itemId={item.id} view={view} />
      {linksOf(item).map((u) => <Line key={u} icon="link" title={linkName(u)} href={u} />)}
      {item.notes && <Line icon="note" title={firstLine(item.notes)} onClick={() => setReading(true)} />}
      {children}
    </Lines>
    <AttachedFiles itemId={item.id} view={view} />
    {reading && item.notes !== null && createPortal(<Notes item={item} view={view} onClose={() => setReading(false)} />, document.body)}
  </>
}

function Notes({ item, view, onClose }: { item: Item; view: TripView; onClose: () => void }) {
  const { busy, error, save } = useSave()
  const [text, setText] = useState(item.notes ?? '')
  return (
    <Sheet title="Details" onClose={onClose}>
      {!view.canEdit ? <p className="notes">{item.notes}</p> : <form onSubmit={(e) => {
        e.preventDefault()
        void save(() => supabase.from('items').update({ notes: text.trim() || null }).eq('id', item.id)).then((ok) => { if (ok) { onClose(); void view.reload() } })
      }}>
        <textarea aria-label="Details" rows={6} maxLength={5000} value={text} disabled={busy} onChange={(e) => setText(e.target.value)} />
        {error && <p role="alert" className="error">{error}</p>}
        <Actions><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></Actions>
      </form>}
    </Sheet>
  )
}

// The small buttons that add one more thing to an event. Viewers can add files of their own.
export function ItemBits({ item, view, details = true, onBackup }: { item: Item; view: TripView; details?: boolean; onBackup?: () => void }) {
  if (!view.documents.rows && !onBackup) return null
  return <div className="bits"><AttachmentButtons itemId={item.id} view={view} details={details} />
    {onBackup && <button type="button" aria-label="Add backup" onClick={onBackup}><Icon name="plus" />Backup</button>}</div>
}
