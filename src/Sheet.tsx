import { useEffect, useRef, type ReactNode } from 'react'
import { useBackToClose } from './back'
import { Icon } from './Icon'

// iPhones lay the keyboard over the page, so a sheet has to move up by its height.
const screenView = window.visualViewport
screenView?.addEventListener('resize', () => {
  const covered = screenView.scale > 1.01 ? 0 : window.innerHeight - screenView.height
  document.documentElement.style.setProperty('--keyboard', `${covered > 120 ? Math.round(covered) : 0}px`)
})

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const typed = useRef(false)
  const leaving = useRef(false)
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal() }, [])

  // Slides away before it closes.
  function leave() {
    const sheet = ref.current
    if (!sheet || leaving.current) return
    leaving.current = true
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return sheet.close()
    sheet.style.transition = ''
    sheet.classList.add('leaving')
    window.setTimeout(() => sheet.close(), 180)
  }
  useBackToClose(leave)

  // Drag the top of the sheet down to close it, like any sheet on a phone.
  const drag = useRef<{ from: number; at: number } | null>(null)
  const moveTo = (y: number) => { if (ref.current) ref.current.style.translate = y ? `0 ${y}px` : '' }
  const letGo = (close: boolean) => {
    drag.current = null
    if (close) return leave()
    ref.current!.style.transition = 'translate .25s'
    moveTo(0)
  }
  return (
    <dialog ref={ref} aria-label={title}
      onClose={(e) => { if (e.target === ref.current) onClose() }}
      onCancel={(e) => { if (e.target === ref.current) { e.preventDefault(); leave() } }}
      onInput={() => { typed.current = true }}
      // Tapping outside closes it, unless that would throw away what was typed.
      onClick={(e) => { if (e.target === ref.current && !typed.current) leave() }}>
      <div className="sheetbody">
        <header
          onPointerDown={(e) => {
            if (e.pointerType !== 'touch' || matchMedia('(min-width: 700px)').matches || (e.target as Element).closest('button')) return
            drag.current = { from: e.clientY, at: e.timeStamp }
            ref.current!.style.transition = ''
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => { if (drag.current) moveTo(Math.max(0, e.clientY - drag.current.from)) }}
          onPointerUp={(e) => {
            if (!drag.current) return
            const far = e.clientY - drag.current.from
            // Far enough, or a quick flick. What was typed is never thrown away.
            letGo(!typed.current && (far > 120 || (far > 40 && far / (e.timeStamp - drag.current.at) > .5)))
          }}
          onPointerCancel={() => { if (drag.current) letGo(false) }}>
          <h2>{title}</h2>
          <button type="button" className="round small" aria-label="Close" onClick={leave}><Icon name="close" /></button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

// A part of a form that folds away. It opens itself if something inside needs fixing.
export const Part = ({ title, open, children }: { title: string; open?: boolean; children: ReactNode }) => (
  <details className="wide part" open={open} onInvalidCapture={(e) => { e.currentTarget.open = true }}>
    <summary>{title}<Icon name="down" /></summary>
    <div className="fields">{children}</div>
  </details>
)
