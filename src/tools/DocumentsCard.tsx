import { useEffect, useState, type FormEvent } from 'react'
import { Badge, Icon, type IconName } from '../Icon'
import { Sheet } from '../Sheet'
import { shortDay } from '../time'
import { supabase } from '../supabase'
import type { TripView } from '../trip/view'
import { Unavailable } from './ExpensesCard'
import { BUCKET, download, fileType, MAX_BYTES } from './files'
import { asLink, field, midSentence, nameOf, useRows, useSave } from './live'
import './tools.css'

export type Doc = {
  id: string; item_id: string | null; kind: 'file' | 'link' | 'note'; title: string; visibility: 'shared' | 'private'
  url: string | null; body: string | null; mime_type: string | null; path: string | null; created_by: string | null; created_at: string
}
const COLUMNS = 'id, item_id, kind, title, visibility, url, body, mime_type, path, created_by, created_at'
export type Documents = ReturnType<typeof useDocuments>

// Loaded once for the whole trip page, because every event shows its own.
export const useDocuments = (tripId: string) => useRows<Doc>(tripId, 'documents', COLUMNS, 'created_at')
// An installed app has no tabs to open a PDF in. Its share button does that job.
const installed = () => window.matchMedia('(display-mode: standalone)').matches
export const iconOf = (d: Doc): IconName => (d.kind === 'link' ? 'link' : d.kind === 'note' ? 'note' : d.mime_type === 'application/pdf' ? 'ticket' : 'photo')

export function DocumentsCard({ view }: { view: TripView }) {
  const { rows, failed, reload } = view.documents
  const [open, setOpen] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  if (!rows) return failed ? <Unavailable title="Documents" icon="folder" retry={reload} /> : null
  const newest = [...rows].reverse()
  const eventOf = (d: Doc) => view.items.find((i) => i.id === d.item_id)?.title
  const current = rows.find((d) => d.id === open)
  const close = () => setOpen(null)
  return (
    <section className="card">
      <header><Badge name="folder" /><h2>Documents</h2>
        <button className="cardicon add" aria-label="Add a document" onClick={() => setOpen('new')}><Icon name="plus" /></button></header>
      <ul>{(all ? newest : newest.slice(0, 4)).map((d) => (
        <li key={d.id}><button onClick={() => setOpen(d.id)}><Badge name={iconOf(d)} />
          <span className="name">{d.title}
            {(eventOf(d) || d.visibility === 'private') && <small>{[eventOf(d), d.visibility === 'private' && 'Only you'].filter(Boolean).join(', ')}</small>}</span>
          <span className="when">{shortDay(d.created_at.slice(0, 10))}</span></button></li>
      ))}</ul>
      {rows.length === 0 && <p className="empty">Tickets, saved links and notes such as the hotel wifi.</p>}
      {rows.length > 4 && !all && <button className="more" onClick={() => setAll(true)}>See all documents</button>}
      {open === 'new' && <NewDocument view={view} onClose={close} onSaved={() => { close(); void reload() }} />}
      {current && <OpenDocument key={current.id} doc={current} view={view} onClose={close} onDeleted={() => { close(); void reload() }} />}
    </section>
  )
}

// Without `itemId` the person picks what it is for, or leaves it on the whole trip.
export function NewDocument({ view, itemId, onClose, onSaved }: { view: TripView; itemId?: string; onClose: () => void; onSaved: () => void }) {
  const { trip, items, canEdit } = view
  const { busy, error, setError, save } = useSave()
  const [kind, setKind] = useState<Doc['kind']>('file')
  const [title, setTitle] = useState('')
  const event = items.find((i) => i.id === itemId)

  // Saves typing a name on a phone, and keeps one the person already typed.
  const nameFrom = (file?: File) => {
    if (file && !title.trim()) setTitle(file.name.replace(/\.[^.]+$/, '').slice(0, 200))
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const id = crypto.randomUUID()
    const file = f.get('file')
    let mime: string | null = null
    if (kind === 'file') {
      if (!(file instanceof File) || !file.size) return setError('Choose a file.')
      if (file.size > MAX_BYTES) return setError('That file is over 10 MB.')
      mime = await fileType(file)
      if (!mime) return setError('Use a PDF or a photo (JPEG, PNG, WebP or HEIC).')
    }
    const row = {
      id, trip_id: trip.id, kind, title: title.trim(), item_id: itemId ?? (field(f, 'item') || null), mime_type: mime,
      visibility: canEdit ? field(f, 'visibility') : 'private',
      url: kind === 'link' ? asLink(field(f, 'url')) : null, body: kind === 'note' ? field(f, 'body') : null,
    }
    if (await save(async () => {
      const made = await supabase.from('documents').insert(row)
      if (made.error || kind !== 'file') return made
      const sent = await supabase.storage.from(BUCKET).upload(`${trip.id}/${id}`, new Blob([file as File], { type: mime! }), { contentType: mime! })
      // Without its file the entry is useless, so take it back.
      if (sent.error) await supabase.from('documents').delete().eq('id', id)
      return sent
    }, kind === 'file' ? "Couldn't upload it. Check your connection and try again. A trip can hold 60 files." : undefined)) onSaved()
  }

  return (
    <Sheet title={event ? `Add to ${event.title}` : 'Add a document'} onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <div className="choices" role="group" aria-label="Type">
          {([['file', 'File'], ['link', 'Link'], ['note', 'Note']] as const).map(([k, l]) =>
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>)}
        </div>
        <fieldset disabled={busy}>
          {kind === 'file' && <label className="wide">PDF or photo, up to 10 MB<input name="file" type="file" required accept="application/pdf,image/jpeg,image/png,image/webp,image/heic"
            onChange={(e) => nameFrom(e.target.files?.[0])} /></label>}
          {kind === 'link' && <label className="wide">Link<input name="url" inputMode="url" required maxLength={1990} /></label>}
          {kind === 'note' && <label className="wide">Note<textarea name="body" rows={4} required maxLength={5000} /></label>}
          <label className="wide">Name<input name="title" required maxLength={200} pattern=".*\S.*" title="A name" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          {canEdit && <label>Who sees it<select name="visibility"><option value="private">Only me</option><option value="shared">Everyone</option></select></label>}
          {!itemId && <label>For<select name="item"><option value="">The whole trip</option>{items.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}</select></label>}
        </fieldset>
        <p className="hint">Don't add passports, payment cards or account passwords.</p>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="actions"><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></div>
      </form>
    </Sheet>
  )
}

export function OpenDocument({ doc, view, onClose, onDeleted }: { doc: Doc; view: TripView; onClose: () => void; onDeleted: () => void }) {
  const { busy, error, save } = useSave()
  const [confirming, setConfirming] = useState(false)
  const [file, setFile] = useState<{ file: File; url: string } | null>()
  const canChange = doc.visibility === 'shared' ? view.canEdit : doc.created_by === view.userId
  const item = view.items.find((i) => i.id === doc.item_id)

  useEffect(() => {
    if (!doc.path || !doc.mime_type) return
    let url = ''
    let gone = false
    void download(doc.path, doc.mime_type, doc.title).then((f) => {
      if (gone) return
      url = f ? URL.createObjectURL(f) : ''
      setFile(f && { file: f, url })
    }, () => { if (!gone) setFile(null) })
    return () => { gone = true; if (url) URL.revokeObjectURL(url) }
  }, [doc.path, doc.mime_type, doc.title])

  async function remove() {
    if (!confirming) return setConfirming(true)
    if (await save(async () => {
      if (doc.path) {
        const gone = await supabase.storage.from(BUCKET).remove([doc.path])
        if (gone.error) return gone
      }
      return supabase.from('documents').delete().eq('id', doc.id)
    }, "Couldn't delete it. Try again.")) onDeleted()
  }

  return (
    <Sheet title={doc.title} onClose={onClose}>
      <p className="lead">{doc.visibility === 'private' ? 'Only you can see this.' : `Shared by ${midSentence(nameOf(view, doc.created_by))}.`}{item && ` For ${item.title}.`}</p>
      {doc.body && <p className="notebody">{doc.body}</p>}
      {doc.url && <a className="button" href={doc.url} target="_blank" rel="noopener noreferrer">Open link</a>}
      {doc.kind === 'file' && file === undefined && <p>Loading…</p>}
      {file === null && <p className="error">Couldn't open this file.</p>}
      {file && file.file.type.startsWith('image/') && file.file.type !== 'image/heic' && <img className="preview" src={file.url} alt={doc.title} />}
      {file && <div className="actions">
        {doc.mime_type === 'application/pdf' && !installed() && <a className="button" href={file.url} target="_blank" rel="noopener">Open</a>}
        <a className="button" href={file.url} download={file.file.name}>Download</a>
        {navigator.canShare?.({ files: [file.file] }) && <button onClick={() => void navigator.share({ files: [file.file] }).catch(() => {})}>Open or share</button>}
      </div>}
      {error && <p role="alert" className="error">{error}</p>}
      {canChange && <div className="actions"><button className="danger" disabled={busy} onClick={() => void remove()}>{confirming ? 'Tap again to delete' : 'Delete'}</button></div>}
    </Sheet>
  )
}
