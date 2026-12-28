import { useEffect, useState } from 'react'
import { Line, Lines } from '../Form'
import { Sheet } from '../Sheet'
import type { TripView } from '../trip/view'
import { calendarFile } from './calendar'
import { forgetTrip, savedTrip, saveTrip } from './offline'
import { PdfSheet } from './PdfSheet'
import './tools.css'

export function TakeAlongCard({ view }: { view: TripView }) {
  const { trip, members, items, flights, cover, cities, crossedDays, userId } = view
  const [saved, setSaved] = useState(false)
  const [open, setOpen] = useState<'menu' | 'pdf' | null>(null)
  const [message, setMessage] = useState('')
  const installed = window.matchMedia('(display-mode: standalone)').matches
  const apple = /iPhone|iPad/.test(navigator.userAgent)
  useEffect(() => { void savedTrip(trip.id).then((s) => setSaved(Boolean(s))) }, [trip.id])

  async function toggle(on: boolean) {
    setMessage('')
    setSaved(on)
    try {
      if (on) {
        await saveTrip(userId, { trip, members, items, flights, cover, cities, crossedDays })
        setMessage('Saved the itinerary, notes and flights. Not booking codes, documents, costs or lists. Signing out erases it.')
      }
      else await forgetTrip(trip.id)
    } catch {
      setSaved(!on)
      setMessage("This browser wouldn't save the trip.")
    }
  }
  function exportCalendar() {
    const url = URL.createObjectURL(new Blob([calendarFile(trip, items, flights)], { type: 'text/calendar' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'trip.ics'
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
  return (
    <section className="card">
      <Lines><Line icon="phone" title="Offline, calendar and PDF" onClick={() => setOpen('menu')} /></Lines>
      {open === 'pdf' && <PdfSheet view={view} onClose={() => setOpen(null)} />}
      {open === 'menu' && <Sheet title="Take it with you" onClose={() => setOpen(null)}>
        <Lines>
          <Line icon="phone" title="Keep offline"><input type="checkbox" role="switch" aria-label="Keep offline" checked={saved} onChange={(e) => void toggle(e.target.checked)} /></Line>
          <Line icon="calendar" title="Add to calendar" onClick={exportCalendar} />
          <Line icon="note" title="Open as PDF" onClick={() => setOpen('pdf')} />
          {!installed && <Line icon="plus" title="Install the app" onClick={() => setMessage(apple
            ? 'In Safari, tap Share, then Add to Home Screen.' : "In your browser's menu, tap Install or Add to Home screen.")} />}
        </Lines>
        <p role="status" className={message ? 'hint' : undefined}>{message}</p>
      </Sheet>}
    </section>
  )
}
