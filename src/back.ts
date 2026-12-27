import { useEffect, useRef } from 'react'

// Lets the phone's back button or swipe close an open sheet instead of leaving the trip.
// While any sheet is open there is one extra step in the history, on the same address.
const sheets: (() => void)[] = []
const onSheetStep = () => Boolean((window.history.state as { sheet?: boolean } | null)?.sheet)

window.addEventListener('popstate', () => { if (!onSheetStep()) sheets.at(-1)?.() })

export function useBackToClose(close: () => void) {
  const latest = useRef(close)
  useEffect(() => { latest.current = close })
  useEffect(() => {
    const own = () => latest.current()
    sheets.push(own)
    if (!onSheetStep()) window.history.pushState({ ...window.history.state, sheet: true }, '')
    return () => {
      sheets.splice(sheets.indexOf(own), 1)
      // One sheet can hand over to the next, so wait and see whether another opened.
      window.setTimeout(() => { if (!sheets.length && onSheetStep()) window.history.back() })
    }
  }, [])
}
