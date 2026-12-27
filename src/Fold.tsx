import { createContext, useContext, useId, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Icon } from './Icon'

type Group = { open: string; setOpen: (id: string) => void }
const One = createContext<Group | null>(null)

// Folds inside this open one at a time.
export function Folds({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState('')
  return <One value={{ open, setOpen }}><div className="folds wide">{children}</div></One>
}

// A closed row with a title and a one-line summary of what's inside. Tapping it shows the rest.
// Leave `summary` empty when there is nothing yet, and it says what `empty` says.
// What's inside stays on the page while closed, so typed fields are kept.
export function Fold({ title, summary, empty = 'None', children }: { title: string; summary?: ReactNode; empty?: string; children: ReactNode }) {
  const id = useId()
  const alone = useState('')
  const group = useContext(One) ?? { open: alone[0], setOpen: alone[1] }
  const row = useRef<HTMLElement>(null)
  const open = group.open === id

  // Closing the one above would pull this row out from under the finger, so scroll by as much.
  function toggle() {
    const top = () => row.current!.getBoundingClientRect().top
    const before = top()
    flushSync(() => group.setOpen(open ? '' : id))
    const moved = top() - before
    if (Math.abs(moved) < 1) return
    const sheet = row.current!.closest('dialog')
    if (sheet) sheet.scrollTop += moved
    else window.scrollBy({ top: moved, behavior: 'instant' })
  }
  return (
    // It opens itself if a field inside needs fixing.
    <details className="fold" open={open} onInvalidCapture={(e) => { if (!e.currentTarget.open) { e.currentTarget.open = true; group.setOpen(id) } }}>
      <summary ref={row} onClick={(e) => { e.preventDefault(); toggle() }}>
        <span className="foldtitle">{title}</span>
        {!open && <span className={summary ? 'foldsum' : 'foldsum none'}>{summary || empty}</span>}<Icon name="down" /></summary>
      <div className="foldbody">{children}</div>
    </details>
  )
}
