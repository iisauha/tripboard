import { useEffect, useRef, type ReactNode } from 'react'
import { Icon } from './Icon'

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title}>
      <header>
        <h2>{title}</h2>
        <button className="round small" aria-label="Close" onClick={() => ref.current?.close()}><Icon name="close" /></button>
      </header>
      {children}
    </dialog>
  )
}
