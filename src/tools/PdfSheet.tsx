import { useEffect, useRef, useState } from 'react'
import { Line, Lines } from '../Form'
import type { IconName } from '../Icon'
import { Sheet } from '../Sheet'
import { supabase, type OptionGroup } from '../supabase'
import type { TripView } from '../trip/view'
import { byDay } from './DocumentsCard'
import { COLUMNS } from './ExpensesCard'
import { FileButtons } from './FileButtons'
import type { Expense } from './money'
import { costsPaper, itineraryPaper, notesPaper } from './papers'
import { writePdf, type Page } from './pdf'
import { filePages } from './pdfFiles'

const WHAT = { itinerary: ['calendar', 'Itinerary'], costs: ['wallet', 'Costs'], documents: ['folder', 'Saved documents'] } as const satisfies Record<string, readonly [IconName, string]>
type What = keyof typeof WHAT
type Ready = { what: What; file: File; url: string; front: string; pages: number; note?: string }
type Made = { pages: Page[]; note?: string }

// Makes a real PDF on the device and opens it like any saved document. The print window it
// replaced never came up in some installed apps. It holds what the person can already see,
// because the database decides what they can load. Booking codes are always left out, since
// the file can end up with anyone.
export function PdfSheet({ view, onClose }: { view: TripView; onClose: () => void }) {
  const { trip, cover, userId } = view
  const [working, setWorking] = useState<{ what: What; text: string } | null>(null)
  const [ready, setReady] = useState<Ready | null>(null)
  const [message, setMessage] = useState('')
  const closed = useRef(false)
  // An event's shared details are in the itinerary instead.
  const docs = byDay(view).filter((d) => !(d.kind === 'note' && d.item_id && d.visibility === 'shared'))
  const ownOnly = docs.some((d) => d.visibility === 'private' && d.created_by === userId)

  useEffect(() => {
    closed.current = false
    return () => { closed.current = true }
  }, [])
  useEffect(() => () => { if (ready) { URL.revokeObjectURL(ready.url); URL.revokeObjectURL(ready.front) } }, [ready])

  async function itinerary(): Promise<Made> {
    const groups = await supabase.from('option_groups').select('*').eq('trip_id', trip.id).overrideTypes<OptionGroup[], { merge: false }>()
    if (groups.error) throw groups.error
    const { pages, missing } = await itineraryPaper(view, groups.data)
    return { pages, note: missing && !cover ? "Some city photos wouldn't load, so drawings took their place." : undefined }
  }
  async function costs(): Promise<Made | string> {
    const { data, error } = await supabase.from('expenses').select(COLUMNS).eq('trip_id', trip.id).overrideTypes<Expense[], { merge: false }>()
    if (error) throw error
    return data.length ? { pages: await costsPaper(view, data) } : 'There are no costs yet.'
  }
  async function documents(): Promise<Made | string> {
    if (!view.documents.rows) throw new Error('Documents are not loaded')
    if (!docs.length) return 'There are no documents yet.'
    const saved = docs.filter((d) => d.kind === 'file')
    const { pages, missing } = await filePages(saved, (n) => setWorking({ what: 'documents', text: `${n} of ${saved.length}` }), () => closed.current)
    const rest = docs.filter((d) => d.kind !== 'file')
    if (rest.length && !closed.current) pages.push(...await notesPaper(view, rest))
    const note = missing.length ? `Couldn't include ${missing.join(', ')}. Open it from Documents.` : undefined
    return pages.length ? { pages, note } : note!
  }
  const make = { itinerary, costs, documents }

  async function start(what: What) {
    if (working) return
    setMessage('')
    setWorking({ what, text: 'Getting ready…' })
    try {
      const made = await make[what]()
      if (closed.current) return
      if (typeof made === 'string') setMessage(made)
      else {
        const name = `${trip.title} ${WHAT[what][1].toLowerCase()}`
        const file = writePdf(made.pages, name, name)
        setReady({ what, file, url: URL.createObjectURL(file), front: URL.createObjectURL(made.pages[0]!.picture), pages: made.pages.length, note: made.note })
      }
    } catch { if (!closed.current) setMessage("Couldn't load everything. Check your connection and try again.") }
    setWorking(null)
  }
  if (ready) return (
    <Sheet key="ready" title={WHAT[ready.what][1]} onClose={() => setReady(null)}>
      <p className="lead">PDF, {ready.pages} {ready.pages === 1 ? 'page' : 'pages'}</p>
      <img className="preview front" src={ready.front} alt="First page" />
      {ready.note && <p role="status" className="hint">{ready.note}</p>}
      <FileButtons file={ready.file} url={ready.url} />
    </Sheet>
  )
  return (
    <Sheet key="pick" title="Open as PDF" onClose={onClose}>
      <Lines>{(Object.keys(WHAT) as What[]).map((what) => (
        <Line key={what} icon={WHAT[what][0]} title={WHAT[what][1]} value={working?.what === what ? working.text : undefined} onClick={() => void start(what)} />
      ))}</Lines>
      <p role="status" className="hint">{message || (ownOnly && 'Saved documents include the ones only you can see.')}</p>
    </Sheet>
  )
}
