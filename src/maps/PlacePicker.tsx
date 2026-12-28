import { useEffect, useRef, useState } from 'react'
import { Big, Lines } from '../Form'
import { Icon } from '../Icon'
import { looksLikeLink, parseLink, parsePosition } from './links'
import { searchPlaces, withName, type Place } from './places'
import './maps.css'

export type Picked = { title?: string; address?: string; url?: string; lat?: number; lng?: number }
type Props = { near?: { lat: number; lng: number }; onPick: (p: Picked) => void }

// Sits inside a form, so it never submits it. Calls onPick with only what it learned:
// a link first, then the position once a search result is chosen.
export function PlacePicker({ near, onPick }: Props) {
  const [text, setText] = useState('')
  const [results, setResults] = useState<Place[] | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const running = useRef<AbortController>(null)
  useEffect(() => () => running.current?.abort(), [])

  async function search(q: string) {
    running.current?.abort()
    if (q.trim().length < 2) return setBusy(false)
    if (looksLikeLink(q)) {
      setBusy(false)
      return setNote("That looks like a link, so it wasn't searched. Paste one that starts with https://, or type the place's name.")
    }
    const ctl = running.current = new AbortController()
    setBusy(true)
    setResults(null)
    try {
      const found = await searchPlaces(q, near, ctl.signal)
      if (ctl.signal.aborted) return
      setResults(found)
      if (!found.length) setNote('No places found. Try adding the city, or paste a Google Maps link.')
    } catch {
      if (!ctl.signal.aborted) setNote("Place search isn't answering. Try again, or paste a Google Maps link.")
    }
    if (!ctl.signal.aborted) setBusy(false)
  }

  function use(value: string) {
    setNote('')
    setResults(null)
    const at = parsePosition(value)
    if (at) { onPick(at); return setNote('Position added.') }
    const link = parseLink(value)
    if (!link) return void search(value)
    const { from, ...picked } = link
    onPick(picked)
    if (link.lat !== undefined) return setNote('Place added from the link.')
    if (link.title && from === 'google') {
      setText(link.title)
      setNote('Link added. Choose the matching place to put it on the map.')
      return void search(link.title)
    }
    setText('')
    setNote("Link added. It doesn't say where the place is, so type its name or address to put it on the map.")
  }

  function choose(place: Place) {
    setResults(null)
    const p = withName(place)
    onPick(p)
    setText('')
    setNote(`${p.title} added.`)
  }

  const name = text.trim()
  return (
    <div className="placepicker wide">
      <Big label="Find a place" icon="pin" value={text} enterKeyHint="search" autoCorrect="off" spellCheck={false} maxLength={4000} placeholder="Place, or paste a link"
        onChange={(e) => { setText(e.target.value); setNote(''); setResults(null); running.current?.abort(); setBusy(false) }}
        onPaste={(e) => {
          const pasted = e.clipboardData.getData('text')
          if (parseLink(pasted)) { e.preventDefault(); use(pasted) }
        }}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (!busy) use(text) } }} />
      <p role="status">{busy ? 'Searching…' : note}</p>
      {name && !results?.length && <Lines><li><button type="button" disabled={busy} onClick={() => use(text)}>
        <span className="plainicon"><Icon name="search" /></span><span className="name">Find “{name}”</span></button></li></Lines>}
      {!!results?.length && <>
        <Lines>{results.slice(0, 4).map((p) => <li key={`${p.lat},${p.lng},${p.title}`}><button type="button" onClick={() => choose(p)}>
          <span className="plainicon"><Icon name="pin" /></span><span className="name">{p.title}<small>{p.address}</small></span></button></li>)}</Lines>
        <small className="credits">Places © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a></small>
      </>}
    </div>
  )
}
