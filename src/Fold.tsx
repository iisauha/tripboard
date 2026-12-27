import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Badge, Icon, type IconName } from './Icon'

type Group = { open: string; setOpen: (id: string) => void }
const One = createContext<Group | null>(null)

// Folds inside this open one at a time.
export function Folds({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState('')
  return <One value={{ open, setOpen }}><div className="folds wide">{children}</div></One>
}

// A closed row with a title and a one-line summary of what's inside. Tapping it shows the rest.
// Leave `summary` empty when there is nothing yet, and it says what `empty` says.
// Turning `show` true opens it, such as for an error inside. For a whole card that folds, put
// one with a `badge` straight inside `<section className="card">`.
// What's inside stays on the page while closed, so typed fields are kept.
export function Fold({ title, summary, empty = 'None', show = false, badge, children }: {
  title: string; summary?: ReactNode; empty?: string; show?: boolean; badge?: IconName; children: ReactNode
}) {
  const id = useId()
  const alone = useState('')
  const group = useContext(One) ?? { open: alone[0], setOpen: alone[1] }
  const row = useRef<HTMLElement>(null)
  const open = group.open === id
  const { setOpen } = group
  useEffect(() => { if (show) setOpen(id) }, [show, id, setOpen])

  // Closing the one above would pull this row out from under the finger, so scroll by as much.
  function toggle() {
    const top = () => row.current!.getBoundingClientRect().top
    const before = top()
    flushSync(() => group.setOpen(open ? '' : id))
    const moved = top() - before
    if (Math.abs(moved) < 1) return
    // On a computer the cards scroll by themselves, on a phone the whole page does.
    const box = row.current!.closest('dialog, .cards')
    if (box) box.scrollTop += moved
    if (!box?.matches('dialog')) window.scrollBy({ top: top() - before, behavior: 'instant' })
  }
  // It opens itself if a field inside needs fixing. With several, the first one wins,
  // because that is where the browser puts the cursor.
  function reveal(self: HTMLDetailsElement) {
    if (self.open || self.parentElement!.querySelector(':scope > .fold[open] :invalid')) return
    self.open = true
    setOpen(id)
  }
  return (
    <details className="fold" open={open} onInvalidCapture={(e) => reveal(e.currentTarget)}>
      <summary ref={row} onClick={(e) => { e.preventDefault(); toggle() }}>
        {badge && <Badge name={badge} />}<span className="foldtitle">{title}</span>
        {!open && <span className={summary ? 'foldsum' : 'foldsum none'}>{summary || empty}</span>}<Icon name="down" /></summary>
      <div className="foldbody"><One value={null}>{children}</One></div>
    </details>
  )
}
