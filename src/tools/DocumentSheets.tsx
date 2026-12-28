import { useEffect, useState, type FormEvent } from 'react'
import { Actions, Big, Line, Lines, Pick, TextButton } from '../Form'
import { Icon } from '../Icon'
import { Sheet } from '../Sheet'
import { supabase } from '../supabase'
import { linkName } from '../trip/links'
import type { TripView } from '../trip/view'
import type { Doc } from './DocumentsCard'
import { BUCKET, download, fileType, MAX_BYTES, PHOTO_OR_PDF, pickFile } from './files'
import { asLink, midSentence, nameOf, useSave } from './live'

// An installed app has no tabs to open a PDF in. Its share button does that job.
const installed = () => window.matchMedia('(display-mode: standalone)').matches
export const seenBy = [['private', 'Only me'], ['shared', 'Everyone']] as const
export type Visibility = Doc['visibility']
// With `itemId` it is for that event. Without, the person picks, or leaves it on the whole trip.
type Adding = { view: TripView; itemId?: string; onClose: () => void; onSaved: () => void }

// One question at a time: what it is, then the thing itself.
export function AddDocument(p: Adding) {
  const [kind, setKind] = useState<'link' | 'note' | File>()
  if (kind === 'link') return <AddLink {...p} />
  if (kind === 'note') return <AddNote {...p} />
  if (kind) return <AddFile {...p} file={kind} />
  return (
    <Sheet title="Add document" onClose={p.onClose}>
      <Lines>
        <Line icon="photo" title="Photo or PDF" onClick={() => pickFile(PHOTO_OR_PDF, setKind)} />
        <Line icon="link" title="Link" onClick={() => setKind('link')} />
        <Line icon="note" title="Note" onClick={() => setKind('note')} />
      </Lines>
    </Sheet>
  )
}

// Who and what a new document is for. Files start private, because tickets carry names and codes.
function useFor({ view, itemId }: Adding, start: Visibility) {
  const [visibility, setVisibility] = useState<Visibility>(view.canEdit ? start : 'private')
  const [forItem, setForItem] = useState(itemId ?? 'trip')
  return {
    row: { trip_id: view.trip.id, item_id: forItem === 'trip' ? null : forItem, visibility },
    what: !itemId && <Pick label="For" value={forItem} onChange={setForItem} options={[['trip', 'Whole trip'], ...view.items.map((i) => [i.id, i.title] as const)]} />,
    who: view.canEdit && <Pick label="Who sees it" value={visibility} options={seenBy} onChange={(v) => setVisibility(v as Visibility)} />,
    // For an event, a link or note is one step, so this says who sees it instead of asking.
    told: itemId && <p className="hint">{view.canEdit ? 'Everyone on the trip sees it.' : 'Only you see it.'}</p>,
  }
}

// "IMG_1234.jpeg" says nothing, so it becomes "Belém Tower" or "Photo".
const readable = (file: File, event?: string) => {
  const name = file.name.replace(/\.[^.]+$/, '').slice(0, 200).trim()
  const camera = /^(img|image|photo|pxl|dsc|scan|screenshot|document|download|file)?[\W_\d]*$/i.test(name)
  return camera ? event ?? (file.type === 'application/pdf' ? 'PDF' : 'Photo') : name
}

export function AddFile(p: Adding & { file: File }) {
  const { view, itemId, file } = p
  const event = view.items.find((i) => i.id === itemId)?.title
  const { busy, error, setError, save } = useSave()
  const [title, setTitle] = useState(() => readable(file, event))
  const { row, what, who } = useFor(p, 'private')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (file.size > MAX_BYTES) return setError('That file is over 10 MB.')
    const type = await fileType(file)
    if (!type) return setError('Use a PDF or a photo (JPEG, PNG, WebP or HEIC).')
    const id = crypto.randomUUID()
    if (await save(async () => {
      const made = await supabase.from('documents').insert({ ...row, id, kind: 'file', title: title.trim(), mime_type: type, url: null, body: null })
      if (made.error) return made
      const sent = await supabase.storage.from(BUCKET).upload(`${view.trip.id}/${id}`, new Blob([file], { type }), { contentType: type })
      // Without its file the entry is useless, so take it back.
      if (sent.error) await supabase.from('documents').delete().eq('id', id)
      return sent
    }, "Couldn't upload it. Check your connection and try again. A trip can hold 60 files.")) p.onSaved()
  }
  return (
    <Sheet title="Add file" onClose={p.onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <fieldset disabled={busy} className="stack">
          <label className="filename"><span className="plainicon"><Icon name={file.type.startsWith('image/') ? 'photo' : 'ticket'} /></span>
            <span><input aria-label="Name" required maxLength={200} pattern=".*\S.*" title="A name" autoComplete="off" value={title} onChange={(e) => setTitle(e.target.value)} />
              {event && <small>{event}</small>}</span><Icon name="edit" /></label>
          {what}{who}
        </fieldset>
        <p className="hint">No passports, cards or passwords.</p>
        {error && <p role="alert" className="error">{error}</p>}
        <Actions><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save file'}</button></Actions>
      </form>
    </Sheet>
  )
}

export function AddLink(p: Adding) {
  const { busy, error, setError, save } = useSave()
  const [link, setLink] = useState('')
  const { row, what, who, told } = useFor(p, 'shared')
  async function submit(e: FormEvent) {
    e.preventDefault()
    // Sharing from another app often adds words around the link.
    const url = asLink(/https?:\/\/\S+/i.exec(link)?.[0] ?? link.trim())
    if (!URL.canParse(url) || !new URL(url).hostname.includes('.') || /\s/.test(url)) return setError("That doesn't look like a link.")
    if (await save(() => supabase.from('documents').insert({ ...row, id: crypto.randomUUID(), kind: 'link', title: linkName(url), url, body: null, mime_type: null }))) p.onSaved()
  }
  return (
    <Sheet title="Add link" onClose={p.onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <fieldset disabled={busy} className="stack">
          <Big label="Paste a link" icon="link" name="url" inputMode="url" autoCapitalize="off" required maxLength={1990} value={link} onChange={(e) => setLink(e.target.value)} />
          {what}{!p.itemId && who}
        </fieldset>
        {told}
        {error && <p role="alert" className="error">{error}</p>}
        <Actions><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save link'}</button></Actions>
      </form>
    </Sheet>
  )
}

// A note has no name of its own, so its first line is its name.
export function noteTitle(body: string) {
  const first = body.split('\n')[0]!.trim()
  return first.length > 80 ? `${first.slice(0, 79).trim()}…` : first
}

// A note for the whole trip. An event's own notes are written on the event (src/trip/EventNotes.tsx).
export function AddNote(p: Adding) {
  const { busy, error, save } = useSave()
  const [text, setText] = useState('')
  const { row, who } = useFor(p, 'private')
  async function submit(e: FormEvent) {
    e.preventDefault()
    const body = text.trim()
    if (!body) return
    if (await save(() => supabase.from('documents').insert({ ...row, id: crypto.randomUUID(), kind: 'note', title: noteTitle(body), body, url: null, mime_type: null }))) p.onSaved()
  }
  return (
    <Sheet title="Add note" onClose={p.onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <fieldset disabled={busy} className="stack">
          <textarea className="wide" name="body" aria-label="Note" rows={3} required maxLength={5000}
            placeholder="House wifi, door code, anything" value={text} onChange={(e) => setText(e.target.value)} />
          {who}
        </fieldset>
        {error && <p role="alert" className="error">{error}</p>}
        <Actions><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save note'}</button></Actions>
      </form>
    </Sheet>
  )
}

export function OpenDocument({ doc, view, onClose, onChanged, onDeleted }: { doc: Doc; view: TripView; onClose: () => void; onChanged: () => Promise<void>; onDeleted: () => void }) {
  const { busy, error, save } = useSave()
  const [confirming, setConfirming] = useState(false)
  const [visibility, setVisibility] = useState(doc.visibility)
  const [file, setFile] = useState<{ file: File; url: string } | null>()
  const mine = doc.created_by === view.userId
  const canChange = doc.visibility === 'shared' ? view.canEdit : mine
  const item = view.items.find((i) => i.id === doc.item_id)
  // A phone's share menu also saves the file, so a phone needs no download button.
  const canShare = file && window.matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file.file] })
  const inTab = doc.mime_type === 'application/pdf' && !installed()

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

  async function share(to: string) {
    const before = visibility
    setVisibility(to as Visibility)
    if (await save(() => supabase.from('documents').update({ visibility: to }).eq('id', doc.id))) void onChanged()
    else setVisibility(before)
  }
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
  const from = !mine && `Added by ${midSentence(nameOf(view, doc.created_by))}`
  return (
    <Sheet title={doc.title} onClose={onClose}>
      {(item || from) && <p className="lead">{[item?.title !== doc.title && item?.title, from].filter(Boolean).join(' • ')}</p>}
      {doc.body && doc.body !== doc.title && <p className="notebody">{doc.body}</p>}
      {doc.kind === 'file' && file === undefined && <p>Loading…</p>}
      {file === null && <p className="error">Couldn't open this file.</p>}
      {file && file.file.type.startsWith('image/') && file.file.type !== 'image/heic' && <img className="preview" src={file.url} alt={doc.title} />}
      {mine && view.canEdit && <Pick label="Who sees it" value={visibility} options={seenBy} disabled={busy} onChange={(v) => void share(v)} />}
      {error && <p role="alert" className="error">{error}</p>}
      {doc.url && <Actions><a className="button primary" href={doc.url} target="_blank" rel="noopener noreferrer">Open link</a></Actions>}
      {file && <Actions>
        {inTab && <a className="button primary" href={file.url} target="_blank" rel="noopener">Open</a>}
        {canShare
          ? <button className={inTab ? undefined : 'primary'} onClick={() => void navigator.share({ files: [file.file] }).catch(() => {})}>{installed() ? 'Open or share' : 'Share'}</button>
          : <a className={inTab ? 'button second' : 'button primary'} href={file.url} download={file.file.name}>Download</a>}
      </Actions>}
      {canChange && <div className="last"><TextButton danger disabled={busy} onClick={() => void remove()}>{confirming ? 'Tap again to delete' : 'Delete'}</TextButton></div>}
    </Sheet>
  )
}
