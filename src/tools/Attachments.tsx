import { useState } from 'react'
import { Icon } from '../Icon'
import type { TripView } from '../trip/view'
import { iconOf, NewDocument, OpenDocument } from './DocumentsCard'
import './attachments.css'

export const hasAttachments = (view: TripView, itemId: string) => Boolean(view.documents.rows?.some((d) => d.item_id === itemId))

// One event's tickets, files, links and notes, to open right there. Shows nothing
// until there is something, unless `add` puts a button for adding beside them.
export function Attachments({ itemId, view, add = false }: { itemId: string; view: TripView; add?: boolean }) {
  const { rows, reload } = view.documents
  const [open, setOpen] = useState<string | null>(null)
  const mine = rows?.filter((d) => d.item_id === itemId) ?? []
  const current = mine.find((d) => d.id === open)
  const close = () => setOpen(null)
  const changed = () => { close(); void reload() }
  // No rows means they couldn't load, such as while offline, so adding would fail too.
  if (!rows || (!mine.length && !add)) return null
  return (
    <>
      <div className="attached">
        {mine.map((d) => <button type="button" key={d.id} onClick={() => setOpen(d.id)}><Icon name={iconOf(d)} />
          <span>{d.title}</span>{d.visibility === 'private' && <span className="onlyyou" role="img" aria-label="Only you can see this"><Icon name="lock" /></span>}</button>)}
        {add && <button type="button" className="attach" onClick={() => setOpen('new')}><Icon name="plus" />Add ticket or file</button>}
      </div>
      {open === 'new' && <NewDocument view={view} itemId={itemId} onClose={close} onSaved={changed} />}
      {current && <OpenDocument key={current.id} doc={current} view={view} onClose={close} onDeleted={changed} />}
    </>
  )
}

// The same, as a titled part of an event's own sheet.
export function AttachmentsSection({ itemId, view }: { itemId: string; view: TripView }) {
  if (!view.documents.rows) return null
  return <section className="attachments"><h3>Tickets and files</h3><Attachments itemId={itemId} view={view} add /></section>
}
