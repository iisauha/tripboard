import { useState } from 'react'
import { AddBits, Actions, Line, Lines } from '../Form'
import { Sheet } from '../Sheet'
import { supabase, type Item } from '../supabase'
import { iconOf, NewDocument, OpenDocument } from '../tools/DocumentsCard'
import { useSave } from '../tools/live'
import { linkName, linksOf } from './links'
import type { TripView } from './view'

// What was added to an event, one row each: its files, links and details. `children` go last.
export function ItemLines({ item, view, children }: { item: Item; view: TripView; children?: React.ReactNode }) {
  const [open, setOpen] = useState('')
  const docs = view.documents.rows?.filter((d) => d.item_id === item.id) ?? []
  const doc = docs.find((d) => d.id === open)
  const close = () => setOpen('')
  return <>
    <Lines>
      {docs.map((d) => <Line key={d.id} icon={iconOf(d)} title={d.title} value={d.visibility === 'private' && 'Only you'} onClick={() => setOpen(d.id)} />)}
      {linksOf(item).map((u) => <Line key={u} icon="link" title={linkName(u)} href={u} />)}
      {item.notes && <Line icon="note" title={item.notes.split('\n').find((l) => l.trim())?.replace(/^\s*[-*•]\s+/, '')} onClick={() => setOpen('notes')} />}
      {children}
    </Lines>
    {doc && <OpenDocument doc={doc} view={view} onClose={close} onDeleted={() => { close(); void view.documents.reload() }} />}
    {open === 'notes' && item.notes !== null && <Notes item={item} view={view} onClose={close} />}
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

// The small buttons that add one more thing to an event.
export function ItemBits({ item, view, details = true, more = [] }: { item: Item; view: TripView; details?: boolean; more?: { label: string; onClick: () => void }[] }) {
  const [adding, setAdding] = useState<'file' | 'link' | 'note'>()
  // No rows means they couldn't load, such as while offline, so adding would fail too.
  if (!view.canEdit || !view.documents.rows) return null
  const close = () => setAdding(undefined)
  return <>
    <AddBits bits={[
      { label: 'File', onClick: () => setAdding('file') }, { label: 'Link', onClick: () => setAdding('link') },
      ...(details ? [{ label: 'Details', onClick: () => setAdding('note') }] : []), ...more,
    ]} />
    {adding && <NewDocument view={view} itemId={item.id} start={adding} onClose={close} onSaved={() => { close(); void view.documents.reload() }} />}
  </>
}
