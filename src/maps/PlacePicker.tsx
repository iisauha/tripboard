import { useEffect, useRef, useState } from 'react'
import { looksLikeLink, parseLink, parsePosition } from './links'
import { searchPlaces, type Place } from './places'
import { hasHouseNumber } from './routes'
import './maps.css'

export type Picked = { title?: string; address?: string; url?: string; lat?: number; lng?: number }
type Props = {
  near?: { lat: number; lng: number }; onPick: (p: Picked) => void
  // The form's own name field. With it, one field does both jobs, and onPick leaves the title out.
  name?: { value: string; onChange: (name: string) => void }
}

// Sits inside a form, so it never submits it. Calls onPick with only what it learned:
// a link first, then the position once a search result is chosen.
export function PlacePicker({ near, onPick, name }: Props) {
  const [typed, setTyped] = useState('')
  const [searched, setSearched] = useState('')
  const text = name ? name.value : typed
  const setText = name ? name.onChange : setTyped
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
    setSearched(q.trim())
    const ctl = running.current = new AbortController()
    setBusy(true)
    setResults(null)
    try {
      const found = await searchPlaces(q, near, ctl.signal)
      if (ctl.signal.aborted) return
      setResults(found)
      if (!found.length) setNote('No places found. Try adding the city, or paste a Google Maps link.')
    } catch {
      if (!ctl.signal.aborted) setNote("Place search isn't answering. You can still type the address yourself.")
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
    // A link pasted next to a name that was typed leaves the name alone.
    const rename = !name || !text.trim() || value === text

    const { from, ...picked } = link
    onPick(name ? { ...picked, title: undefined } : picked)
    if (rename && name) setText(link.title?.slice(0, 200) ?? '')
    if (link.lat !== undefined) return setNote('Place added from the link.')
    if (link.title && from === 'google') {
      if (!name) setText(link.title)
      setNote('Link added. Choose the matching place to put it on the map.')
      return void search(link.title)
    }
    if (!name) setText('')
    setNote("Link added. It doesn't say where the place is, so type its name or address to put it on the map.")
  }

  function choose(place: Place) {
    setResults(null)
    // Without a house number the address only names the area, so it keeps the place's name,
    // whatever the event is called later.
    const p = hasHouseNumber(place.address) ? place : { ...place, address: [place.title, place.address].filter(Boolean).join(', ').slice(0, 300) }
    if (!name) { onPick(p); setText(''); return setNote(`${p.title} added.`) }
    onPick({ ...p, title: undefined })
    if (!text.trim() || text.trim() === searched) setText(p.title.slice(0, 200))
    setNote(p.address ? `On the map: ${p.address}` : 'On the map.')
  }

  return (
    <div className="placepicker wide">
      <label htmlFor="place-search">{name ? 'Name' : 'Find a place'}</label>
      <div className="placesearch">
        <input id="place-search" autoComplete="off" autoCorrect="off" spellCheck={false} value={text}
          {...(name ? { name: 'title', required: true, maxLength: 200, pattern: '.*\\S.*', title: 'A name', placeholder: 'Name, place or link', enterKeyHint: 'done', autoCapitalize: 'words' }
            : { type: 'search', enterKeyHint: 'search', maxLength: 4000, placeholder: 'Name or pasted link' })}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData('text')
            if (parseLink(pasted)) { e.preventDefault(); use(pasted) }
          }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !name) { e.preventDefault(); if (!busy) use(text) } }} />
        <button type="button" disabled={busy || (name && !text.trim())} aria-label={name ? 'Find this place' : undefined} onClick={() => use(text)}>{busy ? 'Searching…' : name ? 'Find' : 'Search'}</button>
      </div>
      <p role="status">{note}</p>
      {!!results?.length && <>
        <ul>{results.map((p) => <li key={`${p.lat},${p.lng},${p.title}`}>
          <button type="button" onClick={() => choose(p)}><b>{p.title}</b><span>{p.address}</span></button></li>)}</ul>
        <small>Places © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a></small>
      </>}
    </div>
  )
}
