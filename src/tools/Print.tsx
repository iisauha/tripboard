import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Line, Lines } from '../Form'
import { photoOf } from '../places/PlacePhoto'
import { Sheet } from '../Sheet'
import { supabase, type OptionGroup } from '../supabase'
import type { TripView } from '../trip/view'
import { byDay } from './DocumentsCard'
import { COLUMNS } from './ExpensesCard'
import type { Expense } from './money'
import { CostsPaper, FilesPaper, ItineraryPaper } from './Paper'
import { loadFiles } from './printFiles'
import './print.css'

type What = 'itinerary' | 'costs' | 'documents'
type Ready = { what: What; paper: ReactNode; note?: string }

const loads = (url: string) => new Promise<boolean>((done) => {
  const image = new Image()
  image.onload = () => done(true)
  image.onerror = () => done(false)
  window.setTimeout(() => done(false), 10_000)
  image.src = url
})

// Builds pages that only show on paper, then opens the print window. They hold what the
// person can already see in the app, because the database decides what they can load.
// Booking codes are always left out, since anyone who finds the paper could use them.
export function PrintTrip({ view, onClose }: { view: TripView; onClose: () => void }) {
  const { trip, cities, cover, userId } = view
  const [working, setWorking] = useState<{ what: What; text: string } | null>(null)
  const [ready, setReady] = useState<Ready | null>(null)
  const [message, setMessage] = useState('')
  const pages = useRef<HTMLDivElement>(null)
  const closed = useRef(false)
  const free = useRef<(() => void) | null>(null)
  // An event's shared details print with the itinerary instead.
  const docs = byDay(view).filter((d) => !(d.kind === 'note' && d.item_id && d.visibility === 'shared'))
  const ownOnly = docs.some((d) => d.visibility === 'private' && d.created_by === userId)

  useEffect(() => {
    closed.current = false
    return () => { closed.current = true; free.current?.() }
  }, [])
  useEffect(() => {
    if (!ready) return
    let gone = false
    const images = [...pages.current!.querySelectorAll('img')].filter((i) => !i.complete)
    void Promise.all(images.map((i) => new Promise((done) => { i.onload = i.onerror = done }))).then(() => {
      if (gone) return
      setWorking(null)
      openWindow(ready)
    })
    return () => { gone = true }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  function openWindow({ what, note }: Ready) {
    setMessage(note ?? '')
    let opened = false
    const before = () => { opened = true }
    // A saved PDF is named after the page.
    const name = document.title
    document.title = `${trip.title} ${what}`
    window.addEventListener('beforeprint', before)
    window.print()
    window.setTimeout(() => {
      window.removeEventListener('beforeprint', before)
      document.title = name
      // An app installed on an iPhone ignored printing until late 2026, without an error.
      if (!opened && !closed.current) setMessage("The print window didn't open. Tap again, or open Trip Board in Safari or Chrome and print there.")
    }, 3000)
  }

  async function itinerary(): Promise<Ready> {
    const photos = cities.flatMap((c) => photoOf(c)?.url ?? [])
    const [groups, ...shown] = await Promise.all([
      supabase.from('option_groups').select('*').eq('trip_id', trip.id).overrideTypes<OptionGroup[], { merge: false }>(), ...photos.map(loads)])
    if (groups.error) throw groups.error
    const broken = new Set(photos.filter((_, n) => !shown[n]))
    return { what: 'itinerary', paper: <ItineraryPaper view={view} groups={groups.data} broken={broken} />,
      note: broken.size && !cover ? "Some city photos wouldn't load, so drawings took their place." : undefined }
  }
  async function costs(): Promise<Ready | string> {
    const { data, error } = await supabase.from('expenses').select(COLUMNS).eq('trip_id', trip.id).overrideTypes<Expense[], { merge: false }>()
    if (error) throw error
    return data.length ? { what: 'costs', paper: <CostsPaper view={view} rows={data} /> } : 'There are no costs to print yet.'
  }
  async function documents(): Promise<Ready | string> {
    if (!view.documents.rows) throw new Error('Documents are not loaded')
    if (!docs.length) return 'There are no documents to print yet.'
    const saved = docs.filter((d) => d.kind === 'file')
    const files = await loadFiles(saved, (n) => setWorking({ what: 'documents', text: `${n} of ${saved.length}` }), () => closed.current)
    if (closed.current) { files.free(); return '' }
    free.current?.()
    free.current = files.free
    const rest = docs.filter((d) => d.kind !== 'file')
    const note = files.missing.length ? `Couldn't include ${files.missing.join(', ')}. Open it from Documents to print it.` : undefined
    return files.pages.length || rest.length ? { what: 'documents', paper: <FilesPaper files={files} rest={rest} />, note } : note!
  }

  async function print(what: What, make: () => Promise<Ready | string>) {
    if (working) return
    // Already prepared: straight to the print window.
    if (ready?.what === what) return openWindow(ready)
    setMessage('')
    setWorking({ what, text: 'Getting ready…' })
    try {
      const made = await make()
      if (closed.current) return
      if (typeof made !== 'string') return setReady(made)
      setMessage(made)
    } catch { if (!closed.current) setMessage("Couldn't load everything. Check your connection and try again.") }
    setWorking(null)
  }
  const value = (what: What) => (working?.what === what ? working.text : undefined)
  return (
    <Sheet title="Print" onClose={onClose}>
      <Lines>
        <Line icon="calendar" title="Itinerary" value={value('itinerary')} onClick={() => void print('itinerary', itinerary)} />
        <Line icon="wallet" title="Costs" value={value('costs')} onClick={() => void print('costs', costs)} />
        <Line icon="folder" title="Saved documents" value={value('documents')} onClick={() => void print('documents', documents)} />
      </Lines>
      <p role="status" className="hint">{message || `To save a PDF, choose it in the print window.${ownOnly ? ' Saved documents include the ones only you can see.' : ''}`}</p>
      {ready && createPortal(<div className="paper" ref={pages}>{ready.paper}</div>, document.body)}
    </Sheet>
  )
}
