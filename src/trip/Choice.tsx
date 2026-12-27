import { useState, type ReactNode } from 'react'
import { Icon } from '../Icon'

// The phone's own list, since that is the one that always works on an iPhone.
export const Choice = ({ label, value, disabled, onChange, children }: {
  label: string; value: string; disabled?: boolean; onChange: (value: string) => void; children: ReactNode
}) => (
  <label className="toward"><span>{label}</span>
    <select aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>{children}</select></label>
)

// Shows a new choice while it is being saved. Null goes back to what is saved.
export function useChoice(saved: string): [string, (value: string | null) => void] {
  const [next, setNext] = useState<string | null>(null)
  if (next === saved) setNext(null)
  return [next ?? saved, setNext]
}

export const More = ({ label, children }: { label: string; children: ReactNode }) => (
  <details className="part"><summary>{label}<Icon name="down" /></summary>{children}</details>
)
