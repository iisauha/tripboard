import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Actions, Pick } from '../Form'
import { Icon } from '../Icon'
import { Sheet } from '../Sheet'
import { supabase, type Item } from '../supabase'
import type { Doc } from '../tools/DocumentsCard'
import { noteTitle, seenBy, type Visibility } from '../tools/DocumentSheets'
import { useSave } from '../tools/live'
import type { TripView } from './view'

// What people wrote about one event, in full, in its own section: tap it to write. A note is a
// `documents` row, so it can be private. Older ones are saved on the event itself.
// Without `add` the section shows only when something is written.
type Note = { key: string; text: string; doc?: Doc; canEdit: boolean }

export function EventNotes({ item, view, add = false }: { item: Item; view: TripView; add?: boolean }) {
  const [open, setOpen] = useState<string | null>(null)
  const { rows } = view.documents
  const notes: Note[] = (rows ?? []).filter((d) => d.item_id === item.id && d.kind === 'note').map((d) =>
    ({ key: d.id, text: d.body ?? d.title, doc: d, canEdit: d.visibility === 'shared' ? view.canEdit : d.created_by === view.userId }))
  if (item.notes) notes.push({ key: 'event', text: item.notes, canEdit: view.canEdit })
  // One place to write is enough. Someone who can only read the shared note gets one of their own.
  const canAdd = add && rows !== null && !notes.some((n) => n.canEdit)
  if (!notes.length && !canAdd) return null
  const current = notes.find((n) => n.key === open)
  const close = () => setOpen(null)
  return (
    <section className="attached eventnotes">
      <h3>Notes</h3>
      {notes.map((n) => <button type="button" key={n.key} onClick={() => setOpen(n.key)}>
        <span>{n.text}</span>{n.doc?.visibility === 'private' && <small>Only you</small>}</button>)}
      {canAdd && <button type="button" className="blank" onClick={() => setOpen('new')}><span>Add notes</span><Icon name="edit" /></button>}
      {(current || (open === 'new' && canAdd)) && createPortal(<Write key={open} item={item} view={view} note={current} onClose={close} />, document.body)}
    </section>
  )
}

function Write({ item, view, note, onClose }: { item: Item; view: TripView; note?: Note; onClose: () => void }) {
  const { busy, error, save } = useSave()
  const [text, setText] = useState(note?.text ?? '')
  const doc = note?.doc
  const [visibility, setVisibility] = useState<Visibility>(doc?.visibility ?? (view.canEdit ? 'shared' : 'private'))
  if (note && !note.canEdit) return <Sheet title="Notes" onClose={onClose}><p className="notebody">{note.text}</p></Sheet>

  function store() {
    const body = text.trim()
    const table = supabase.from('documents')
    if (note && !doc) return supabase.from('items').update({ notes: body || null }).eq('id', item.id).select('id').single()
    if (doc && !body) return table.delete().eq('id', doc.id)
    // Asking for the row back makes a note that is gone an error, not a silent loss of what was typed.
    if (doc) return table.update({ title: noteTitle(body), body, visibility }).eq('id', doc.id).select('id').single()
    return table.insert({ id: crypto.randomUUID(), trip_id: view.trip.id, item_id: item.id, kind: 'note', title: noteTitle(body), body, visibility, url: null, mime_type: null })
  }
  async function submit() {
    if (!note && !text.trim()) return onClose()
    if (await save(store)) { onClose(); void (note && !doc ? view.reload() : view.documents.reload()) }
  }
  return (
    <Sheet title="Notes" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <fieldset disabled={busy} className="stack">
          <textarea className="wide" aria-label="Notes" rows={5} maxLength={5000} placeholder="Meet at the north gate" value={text} onChange={(e) => setText(e.target.value)} />
          {doc && doc.created_by === view.userId && view.canEdit && <Pick label="Who sees it" value={visibility} options={seenBy} onChange={(v) => setVisibility(v as Visibility)} />}
        </fieldset>
        {!note && <p className="hint">{view.canEdit ? 'Everyone on the trip sees it.' : 'Only you see it.'}</p>}
        {error && <p role="alert" className="error">{error}</p>}
        <Actions><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></Actions>
      </form>
    </Sheet>
  )
}
