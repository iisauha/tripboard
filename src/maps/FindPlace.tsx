import { useEffect, useRef, useState } from 'react'
import { Big, Lines } from '../Form'
import { Icon, type IconName } from '../Icon'
import { looksLikeLink, parseLink, parsePosition } from './links'
import { typedAddress } from './near'
import { searchPlaces, withName, type Near, type Place } from './places'
import './maps.css'

// What was chosen. No address or position means only a name was typed.
export type Found = { title: string; address?: string; url?: string; lat?: number; lng?: number }

// The first step of adding something: type a name or paste a link, then pick the place or
// just use the name. Typing sends nothing: only the Find row or Return searches, because the
// free services don't allow suggestions while someone types. See places.ts. `keep` is the address it has now, offered when only the name changes.
export function FindPlace({ start, icon, placeholder, keep, near, city, search = true, onFound }: {
  start: string; icon: IconName; placeholder: string; keep?: string; near?: Near; city?: string; search?: boolean
  onFound: (found: Found, renamed?: boolean) => void
}) {
  const [text, setText] = useState(start)
  const [results, setResults] = useState<Place[]>([])
  const [link, setLink] = useState<{ url?: string; lat?: number; lng?: number }>({})
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const running = useRef<AbortController>(null)
  const name = text.trim()
  useEffect(() => () => running.current?.abort(), [])

  async function look(q: string) {
    running.current?.abort()
    if (!search || !q.trim() || looksLikeLink(q)) return setBusy(false)
    const ctl = running.current = new AbortController()
    setBusy(true)
    setNote('')
    try {
      const found = await searchPlaces(q, near, ctl.signal)
      if (ctl.signal.aborted) return
      setResults(found)
      if (!found.length) setNote('No places found. You can still use what you typed as the address.')
    } catch {
      if (!ctl.signal.aborted) setNote("Place search isn't answering. You can still use what you typed as the address.")
    }
    if (!ctl.signal.aborted) setBusy(false)
  }

  function type(value: string) {
    setText(value)
    setNote('')
    setResults([])
    running.current?.abort()
    setBusy(false)
  }

  // The keyboard leaves first, so the sheet has settled before the next step shows.
  function use(found: Found, renamed = false) {
    running.current?.abort()
    ;(document.activeElement as HTMLElement | null)?.blur()
    onFound({ ...link, ...found, title: found.title.slice(0, 200) }, renamed)
  }

  // True when it was a link or a position, which is kept and never searched for.
  function take(value: string) {
    const at = parsePosition(value)
    const found = at ?? parseLink(value)
    if (!found) return false
    setResults([])
    setLink(at ?? { url: parseLink(value)!.url, lat: found.lat, lng: found.lng })
    const title = 'title' in found ? found.title?.slice(0, 200) : undefined
    // A name that was already typed stays.
    const typed = looksLikeLink(name) || parsePosition(name) ? '' : name
    setText(typed || title || '')
    setNote(at ? 'Position added. Now give it a name.' : typed || title ? 'Link added.' : 'Link added. Now give it a name.')
    if (title && !typed && found.lat === undefined) void look(title)
    return true
  }
  const justUse = () => {
    if (!name || take(name)) return
    // It can hold a private code, so it is neither searched for nor kept as a name.
    if (looksLikeLink(name)) return setNote("That link can't be used. Paste one that starts with https://, or type a name.")
    use({ title: name })
  }

  return (
    <div className="findplace">
      <Big label="Name" icon={icon} value={text} maxLength={2000} placeholder={placeholder} enterKeyHint={search ? 'search' : 'done'}
          autoCorrect="off" autoCapitalize="words" spellCheck={false}
          onChange={(e) => type(e.target.value)}
          onPaste={(e) => { if (take(e.clipboardData.getData('text'))) e.preventDefault() }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault()
            if (!search) return justUse()
            if (looksLikeLink(text) || parsePosition(text)) justUse()
            else void look(text)
          }} />
      <p role="status">{busy ? 'Searching…' : note}</p>
      {name && <Lines>
        {search && !results.length && !looksLikeLink(name) && !parsePosition(name) && <li><button type="button" disabled={busy} onClick={() => void look(name)}>
          <span className="plainicon"><Icon name="search" /></span><span className="name">Find “{name}”</span></button></li>}
        {results.slice(0, 4).map((p) => <li key={`${p.lat},${p.lng},${p.title}`}><button type="button" onClick={() => use(withName(p))}>
          <span className="plainicon"><Icon name="pin" /></span><span className="name">{p.title}<small>{p.address}</small></span></button></li>)}
        {keep && link.lat === undefined && name !== start.trim() && !looksLikeLink(name) && <li><button type="button" onClick={() => use({ title: name }, true)}>
          <span className="plainicon"><Icon name="edit" /></span><span className="name">Rename to “{name}”<small>Stays at {keep}</small></span></button></li>}
        {search && !looksLikeLink(name) && !parsePosition(name) && <li><button type="button" onClick={() => use({ title: name, address: typedAddress(name, city) })}>
          <span className="plainicon"><Icon name="pin" /></span><span className="name">Use this address<small>{typedAddress(name, city)}</small></span></button></li>}
        <li><button type="button" onClick={justUse}><span className="plainicon"><Icon name="plus" /></span><span className="name">{looksLikeLink(name) ? 'Use this link' : <>Just use “{name}”</>}</span></button></li>
      </Lines>}
      {results.length > 0 && <small className="credits">Places © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a></small>}
    </div>
  )
}
