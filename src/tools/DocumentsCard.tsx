import { useState } from 'react'
import { Line, Lines } from '../Form'
import { Badge, Icon, type IconName } from '../Icon'
import { dayAndDate, today } from '../time'
import { isRide } from '../trip/schedule'
import type { TripView } from '../trip/view'
import { AddDocument, OpenDocument } from './DocumentSheets'
import { Unavailable } from './ExpensesCard'
import { useRows } from './live'
import './tools.css'

export type Doc = {
  id: string; item_id: string | null; kind: 'file' | 'link' | 'note'; title: string; visibility: 'shared' | 'private'
  url: string | null; body: string | null; mime_type: string | null; path: string | null; created_by: string | null; created_at: string
}
const COLUMNS = 'id, item_id, kind, title, visibility, url, body, mime_type, path, created_by, created_at'
export type Documents = ReturnType<typeof useDocuments>

// Loaded once for the whole trip page, because every event shows its own.
export const useDocuments = (tripId: string) => useRows<Doc>(tripId, 'documents', COLUMNS, 'created_at')
export const iconOf = (d: Doc): IconName => (d.kind === 'link' ? 'link' : d.kind === 'note' ? 'note' : d.mime_type === 'application/pdf' ? 'ticket' : 'photo')

const dayIn = (view: TripView, d: Doc) => view.items.find((i) => i.id === d.item_id)?.day ?? ''
// An event's notes belong to the event and show only there. A ride nobody picked has nowhere to show them.
const isEventNote = (view: TripView, d: Doc) => d.kind === 'note' && view.items.some((i) => i.id === d.item_id && (i.day || !isRide(i)))
// The trip's documents: what's coming up first, then what's for the whole trip, then what's over.
export function byDay(view: TripView) {
  const place = (d: Doc) => { const day = dayIn(view, d); return !day ? '1' : day >= today() ? `0${day}` : `2${day}` }
  return (view.documents.rows ?? []).filter((d) => !isEventNote(view, d)).sort((a, b) => place(a).localeCompare(place(b)))
}

const FEW = 6
export function DocumentsCard({ view }: { view: TripView }) {
  const { rows, failed, reload } = view.documents
  const [open, setOpen] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  if (!rows) return failed ? <Unavailable title="Documents" icon="folder" retry={reload} /> : null
  const dayOf = (d: Doc) => dayIn(view, d)
  const sorted = byDay(view)
  const current = sorted.find((d) => d.id === open)
  const close = () => setOpen(null)
  const changed = () => { close(); void reload() }
  return (
    <section className="card">
      <header><Badge name="folder" /><h2>Documents</h2>
        <button className="cardicon add" aria-label="Add document" onClick={() => setOpen('new')}><Icon name="plus" /></button></header>
      {sorted.length > 0 ? <Lines>{(all || sorted.length <= FEW ? sorted : sorted.slice(0, FEW - 1)).map((d) => (
        <Line key={d.id} arrow={false} icon={iconOf(d)} title={d.title} value={dayOf(d) ? dayAndDate(dayOf(d)) : d.item_id ? 'No day yet' : 'Whole trip'} onClick={() => setOpen(d.id)} />
      ))}</Lines> : <p className="empty">Tickets, links and notes, all in one place.</p>}
      {sorted.length > FEW && !all && <button className="more" onClick={() => setAll(true)}>See all {sorted.length}</button>}
      {open === 'new' && <AddDocument view={view} onClose={close} onSaved={changed} />}
      {current && <OpenDocument key={current.id} doc={current} view={view} onClose={close} onChanged={reload} onDeleted={changed} />}
    </section>
  )
}
