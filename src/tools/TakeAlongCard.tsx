import { useEffect, useState } from 'react'
import { Badge } from '../Icon'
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
  const installed = window.matchMedia('(display-mode: standalone)').matches
  const apple = /iPhone|iPad/.test(navigator.userAgent)
  useEffect(() => { void savedTrip(trip.id).then((s) => setSaved(Boolean(s))) }, [trip.id])

  async function toggle(on: boolean) {
    setMessage('')
    setSaved(on)
    try {
      if (on) await saveTrip(userId, { trip, members, items, flights, cover, cities })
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
      <header><Badge name="phone" /><h2>Take it with you</h2></header>
      <ul className="rows">
        <li><label className="inline"><input type="checkbox" role="switch" checked={saved} onChange={(e) => void toggle(e.target.checked)} />
          <span className="name">Keep on this device for offline<small>Saves the itinerary, notes and flights, without booking codes, documents, costs or lists. Only turn this on for your own device. Signing out erases it.</small></span></label></li>
        <li><span className="name">Add to your calendar<small>A copy that won't update when the trip changes.</small></span><button onClick={exportCalendar}>Export</button></li>
        <li><span className="name">Print or save as PDF<small>The whole trip, day by day.</small></span><button onClick={() => setPrinting(true)}>Print</button></li>
      </ul>
      {!installed && <p className="hint">{apple ? 'To install the app, tap Share in Safari, then Add to Home Screen.' : "To install the app, open your browser's menu and choose Install or Add to Home screen."}</p>}
      {printing && <PrintTrip view={view} onClose={() => setPrinting(false)} />}
      {message && <p role="alert" className="error">{message}</p>}
    </section>
  )
}
