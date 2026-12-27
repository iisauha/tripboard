import { useEffect, useRef } from 'react'

// Lets the phone's back button or swipe close the top sheet instead of leaving the trip.
// Every open sheet has its own step in the history, on the same address, numbered by how
// many sheets are open there. The step is added by the tap that opens the sheet, because
// browsers may skip steps a page adds on its own.
const sheets: (() => void)[] = []
const step = () => (window.history.state as { sheet?: number } | null)?.sheet ?? 0

window.addEventListener('popstate', () => { for (const close of sheets.slice(step()).reverse()) close() })

export function useBackToClose(close: () => void) {
  const latest = useRef(close)
  useEffect(() => { latest.current = close })
  useEffect(() => {
    const own = () => latest.current()
    sheets.push(own)
    if (step() < sheets.length) window.history.pushState({ ...window.history.state, sheet: sheets.length }, '')
    return () => {
      sheets.splice(sheets.indexOf(own), 1)
      // One sheet can hand over to the next, so wait and see whether another opened.
      window.setTimeout(() => { if (step() > sheets.length) window.history.go(sheets.length - step()) })
    }
  }, [])
}
