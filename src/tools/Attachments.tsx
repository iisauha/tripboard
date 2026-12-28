import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Line, Lines } from '../Form'
import { Icon } from '../Icon'
import type { TripView } from '../trip/view'
import { iconOf, type Doc } from './DocumentsCard'
import { AddFile, AddLink, AddNote, OpenDocument } from './DocumentSheets'
import { PHOTO_OR_PDF, pickFile } from './files'

type Props = { itemId: string; view: TripView }
const on = ({ itemId, view }: Props) => view.documents.rows?.filter((d) => d.item_id === itemId) ?? []

// One event's links and details, then its files under their own heading, for any sheet about it:
//   <Lines><AttachmentRows itemId={i.id} view={view} /></Lines>
//   <AttachedFiles itemId={i.id} view={view} />
//   <div className="bits"><AttachmentButtons itemId={i.id} view={view} /></div>
// Their own sheets open on the page itself, so the styles around them don't reach in.
export const AttachmentRows = (p: Props) => <Rows {...p} docs={on(p).filter((d) => d.kind !== 'file')} />
export function AttachedFiles(p: Props) {
  const files = on(p).filter((d) => d.kind === 'file')
  return files.length > 0 && <section className="attached"><h3>Attached files</h3><Lines><Rows {...p} docs={files} /></Lines></section>
}

function Rows({ docs, ...p }: Props & { docs: Doc[] }) {
  const [open, setOpen] = useState<string | null>(null)
  const { reload } = p.view.documents
  const current = docs.find((d) => d.id === open)
  const close = () => setOpen(null)
  return <>
    {docs.map((d) => <Line key={d.id} icon={d.kind === 'file' ? 'clip' : iconOf(d)} title={d.title} value={d.kind === 'file' && (d.mime_type === 'application/pdf' ? 'PDF' : 'Photo')} onClick={() => setOpen(d.id)} />)}
    {current && createPortal(<OpenDocument key={current.id} doc={current} view={p.view} onClose={close} onChanged={reload} onDeleted={() => { close(); void reload() }} />, document.body)}
  </>
}

export function AttachmentButtons({ details = true, ...p }: Props & { details?: boolean }) {
  const [open, setOpen] = useState<'link' | 'details' | File | null>(null)
  const { rows, reload } = p.view.documents
  // They couldn't load, such as while offline, so adding would fail too.
  if (!rows) return null
  const close = () => setOpen(null)
  const adding = { ...p, onClose: close, onSaved: () => { close(); void reload() } }
  const sheet = open instanceof File ? <AddFile {...adding} file={open} /> : open === 'link' ? <AddLink {...adding} /> : open && <AddNote {...adding} />
  const bit = (label: string, onClick: () => void) => <button type="button" aria-label={`Add ${label.toLowerCase()}`} onClick={onClick}><Icon name="plus" />{label}</button>
  return <>
    {bit('File', () => pickFile(PHOTO_OR_PDF, setOpen))}
    {bit('Link', () => setOpen('link'))}
    {details && bit('Details', () => setOpen('details'))}
    {sheet && createPortal(sheet, document.body)}
  </>
}
