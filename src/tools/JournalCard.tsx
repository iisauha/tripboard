import { useEffect, useState, type FormEvent } from 'react'
import { Badge, Icon } from '../Icon'
import { Sheet } from '../Sheet'
import { supabase } from '../supabase'
import { longDay, shortDay, today } from '../time'
import { shrinkPhoto } from '../trip/photo'
import type { TripView } from '../trip/view'
import { Unavailable } from './ExpensesCard'
import { download, PHOTOS } from './files'
import { field, nameOf, useRows, useSave } from './live'
import './tools.css'

type Entry = { id: string; day: string; body: string | null; visibility: 'shared' | 'private'; created_by: string | null }
type Photo = { id: string; entry_id: string; path: string }
const MAX_PHOTOS = 10

export function JournalCard({ view }: { view: TripView }) {
  const { trip } = view
  const entries = useRows<Entry>(trip.id, 'journal_entries', 'id, day, body, visibility, created_by', 'day')
  const photos = useRows<Photo>(trip.id, 'journal_photos', 'id, entry_id, path', 'created_at')
  const [open, setOpen] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const reload = () => { void entries.reload(); void photos.reload() }
  if (!entries.rows || !photos.rows) return entries.failed || photos.failed ? <Unavailable title="Journal" icon="photo" retry={reload} /> : null
  const newest = [...entries.rows].reverse()
  const photosOf = (id: string) => photos.rows!.filter((p) => p.entry_id === id)
  const current = newest.find((e) => e.id === open)
  const close = () => { setOpen(null); reload() }
  return (
    <section className="card">
      <header><Badge name="photo" /><h2>Journal</h2>
        <button className="cardicon add" aria-label="Write in the journal" onClick={() => setOpen('new')}><Icon name="plus" /></button></header>
      <ul>{(all ? newest : newest.slice(0, 3)).map((e) => {
        const own = photosOf(e.id)
        return <li key={e.id}><button className="entry" onClick={() => setOpen(e.id)}>
          <span className="entryhead"><b>{longDay(e.day)}</b><small>{nameOf(view, e.created_by)}{e.visibility === 'private' && ', only you can see it'}</small></span>
          {e.body && <span className="entrytext">{e.body}</span>}
          {own.length > 0 && <span className="thumbs">{own.slice(0, 3).map((p) => <JournalPhoto key={p.id} photo={p} alt="" />)}
            {own.length > 3 && <span>{own.length - 3} more</span>}</span>}</button></li>
      })}</ul>
      {newest.length === 0 && <p className="empty">A few words and photos for each day.</p>}
      {newest.length > 3 && !all && <button className="more" onClick={() => setAll(true)}>See all entries</button>}
      {open === 'new' && <NewEntry view={view} onClose={() => setOpen(null)} onSaved={close} />}
      {current && <OpenEntry key={current.id} entry={current} photos={photosOf(current.id)} view={view} onClose={() => setOpen(null)} onSaved={close} />}
    </section>
  )
}

function JournalPhoto({ photo, alt }: { photo: Photo; alt: string }) {
  const [url, setUrl] = useState<string | null>()
  useEffect(() => {
    let made = ''
    let gone = false
    void download(photo.path, 'image/jpeg', 'photo', PHOTOS).then((f) => {
      if (gone) return
      made = f ? URL.createObjectURL(f) : ''
      setUrl(made || null)
    }, () => { if (!gone) setUrl(null) })
    return () => { gone = true; if (made) URL.revokeObjectURL(made) }
  }, [photo.path])
  if (url === null) return <span className="nophoto">Photo unavailable</span>
  return url ? <img src={url} alt={alt} /> : <span className="nophoto" />
}

// Redrawing the photo also drops hidden data such as where it was taken.
async function photoBlob(file: File) {
  const base64 = (await shrinkPhoto(file)).split(',')[1]!
  return new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'image/jpeg' })
}

function NewEntry({ view, onClose, onSaved }: { view: TripView; onClose: () => void; onSaved: () => void }) {
  const { trip, days, day, canEdit } = view
  const { busy, error, setError, save } = useSave()
  const [progress, setProgress] = useState('')
  const [count, setCount] = useState(0)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const files = f.getAll('photos').filter((x): x is File => x instanceof File && x.size > 0)
    const body = field(f, 'body') || null
    if (!body && !files.length) return setError('Write something or add a photo.')
    if (files.length > MAX_PHOTOS) return setError(`Add up to ${MAX_PHOTOS} photos at a time.`)
    let unreadable = ''
    const ok = await save(async () => {
      const blobs: Blob[] = []
      for (const file of files) {
        try { blobs.push(await photoBlob(file)) } catch { unreadable = file.name; return { error: true } }
      }
      const id = crypto.randomUUID()
      const made = await supabase.from('journal_entries').insert({ id, trip_id: trip.id, day: field(f, 'day'), body, visibility: canEdit ? field(f, 'visibility') : 'private' })
      if (made.error) return made
      const done: string[] = []
      for (const [n, blob] of blobs.entries()) {
        setProgress(`Uploading ${n + 1} of ${blobs.length}…`)
        const photo = crypto.randomUUID()
        const row = await supabase.from('journal_photos').insert({ id: photo, trip_id: trip.id, entry_id: id })
        const sent = row.error ? row : await supabase.storage.from(PHOTOS).upload(`${trip.id}/${photo}`, blob, { contentType: 'image/jpeg' })
        if (sent.error) {
          // All or nothing, so trying again doesn't leave a second, half-finished entry.
          if (done.length) await supabase.storage.from(PHOTOS).remove(done)
          await supabase.from('journal_entries').delete().eq('id', id)
          return sent
        }
        done.push(`${trip.id}/${photo}`)
      }
      return made
    }, "Couldn't save it. Check your connection and try again. A trip can hold 300 photos.")
    setProgress('')
    if (unreadable) setError(`"${unreadable}" couldn't be opened as a photo. Try a JPEG or PNG.`)
    if (ok) onSaved()
  }

  return (
    <Sheet title="Journal" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <fieldset disabled={busy}>
          <label>Day<select name="day" defaultValue={days.includes(today()) ? today() : day}>{days.map((d) => <option key={d} value={d}>{shortDay(d)}</option>)}</select></label>
          {canEdit && <label>Who sees it<select name="visibility"><option value="shared">Everyone</option><option value="private">Only me</option></select></label>}
          <label className="wide">What happened<textarea name="body" rows={5} maxLength={5000} /></label>
          <label className="wide filebutton pickphotos"><Icon name="photo" />{count ? `${count} ${count === 1 ? 'photo' : 'photos'} chosen` : 'Add photos'}
            <input name="photos" type="file" accept="image/*" multiple onChange={(e) => setCount(e.target.files?.length ?? 0)} /></label>
        </fieldset>
        <p className="hint">Photos are saved smaller and without their location, so keep the originals.</p>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="actions"><button className="primary" disabled={busy}>{busy ? progress || 'Saving…' : 'Save'}</button></div>
      </form>
    </Sheet>
  )
}

function OpenEntry({ entry, photos, view, onClose, onSaved }: {
  entry: Entry; photos: Photo[]; view: TripView; onClose: () => void; onSaved: () => void
}) {
  const { busy, error, setError, save } = useSave()
  const [confirming, setConfirming] = useState(false)
  const [editing, setEditing] = useState(false)
  const mine = entry.created_by === view.userId
  const canRemove = mine || (view.role === 'owner' && entry.visibility === 'shared')
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const body = field(new FormData(e.currentTarget), 'body') || null
    if (!body && !photos.length) return setError('Write something, or delete the entry.')
    if (await save(() => supabase.from('journal_entries').update({ body }).eq('id', entry.id))) onSaved()
  }
  async function remove() {
    if (!confirming) return setConfirming(true)
    if (await save(async () => {
      if (photos.length) {
        const gone = await supabase.storage.from(PHOTOS).remove(photos.map((p) => p.path))
        if (gone.error) return gone
      }
      return supabase.from('journal_entries').delete().eq('id', entry.id)
    }, "Couldn't delete it. Try again.")) onSaved()
  }
  return (
    <Sheet title={longDay(entry.day)} onClose={onClose}>
      <p className="lead">{nameOf(view, entry.created_by)}{entry.visibility === 'private' && ', only you can see it'}</p>
      {editing ? <form onSubmit={(e) => void submit(e)}>
        <label>What happened<textarea name="body" rows={6} maxLength={5000} defaultValue={entry.body ?? ''} /></label>
        <div className="actions"><button className="primary" disabled={busy}>Save</button><button type="button" onClick={() => setEditing(false)}>Cancel</button></div>
      </form> : entry.body && <p className="notebody">{entry.body}</p>}
      <div className="album">{photos.map((p, n) => <JournalPhoto key={p.id} photo={p} alt={`Photo ${n + 1} from ${longDay(entry.day)}`} />)}</div>
      {error && <p role="alert" className="error">{error}</p>}
      {canRemove && !editing && <div className="actions">
        {mine && <button onClick={() => setEditing(true)}>Edit words</button>}
        <button className="danger" disabled={busy} onClick={() => void remove()}>{confirming ? 'Tap again to delete' : 'Delete'}</button></div>}
    </Sheet>
  )
}
