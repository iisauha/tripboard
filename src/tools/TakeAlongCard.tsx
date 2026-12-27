import { useEffect, useState } from 'react'
import { Fold } from '../Fold'
import type { TripView } from '../trip/view'
import { calendarFile } from './calendar'
import { forgetTrip, savedTrip, saveTrip } from './offline'
import { PrintTrip } from './Print'
import './tools.css'

export function TakeAlongCard({ view }: { view: TripView }) {
  const { trip, members, items, flights, cover, cities, userId } = view
  const [saved, setSaved] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [message, setMessage] = useState('')
  const [help, setHelp] = useState(false)
  const installed = window.matchMedia('(display-mode: standalone)').matches
  const apple = /iPhone|iPad/.test(navigator.userAgent)
  useEffect(() => { void savedTrip(trip.id).then((s) => setSaved(Boolean(s))) }, [trip.id])

  async function toggle(on: boolean) {
    setMessage('')
    setSaved(on)
    try {
      if (on) {
        await saveTrip(userId, { trip, members, items, flights, cover, cities })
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
      <Fold badge="phone" title="Offline and print" summary={saved && 'Saved here'} empty="">
      <ul className="rows">
        <li><label className="inline"><input type="checkbox" role="switch" checked={saved} onChange={(e) => void toggle(e.target.checked)} />
          <span className="name">Keep offline<small>Only on your own device</small></span></label></li>
        <li><span className="name">Add to calendar<small>Won't update later</small></span><button onClick={exportCalendar}>Export</button></li>
        <li><span className="name">Print or save as PDF</span><button onClick={() => setPrinting(true)}>Print</button></li>
        {!installed && <li><span className="name">Install the app</span><button aria-expanded={help} onClick={() => setHelp(!help)}>{help ? 'Hide' : 'How'}</button></li>}
      </ul>
      {help && <p className="hint">{apple ? 'In Safari, tap Share, then Add to Home Screen.' : "In your browser's menu, tap Install or Add to Home screen."}</p>}
      {message && <p role="status" className="hint">{message}</p>}
      </Fold>
      {printing && <PrintTrip view={view} onClose={() => setPrinting(false)} />}
    </section>
  )
}
