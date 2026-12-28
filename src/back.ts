import { useEffect, useLayoutEffect, useRef } from 'react'

// Lets the phone's back button or swipe close the top sheet instead of leaving the trip.
// Every open sheet has its own step in the history, on the same address, numbered by how
// many sheets are open there. The step is added by the tap that opens the sheet, because
// browsers may skip steps a page adds on its own.
const sheets: (() => void)[] = []
const step = () => (window.history.state as { sheet?: number } | null)?.sheet ?? 0
const addStep = () => { if (step() < sheets.length) window.history.pushState({ ...window.history.state, sheet: sheets.length }, '') }

// Going back takes a moment. Sheets that close together must share one trip back: if each
// made its own, they would add up and leave the trip.
let waiting = false
let returning = false // on our own way back, not one the person asked for
function settle() {
  if (waiting || returning) return
  waiting = true
  // One sheet can hand over to the next, so wait and see whether another opened.
  window.setTimeout(() => {
    waiting = false
    if (step() <= sheets.length) return
    returning = true
    window.history.go(sheets.length - step())
  })
}

window.addEventListener('popstate', () => {
  if (!returning) { for (const close of sheets.slice(step()).reverse()) close(); return }
  // Our own trip back is over. Sheets may have opened or closed in the meantime.
  returning = false
  addStep()
  settle()
})

export function useBackToClose(close: () => void) {
  const latest = useRef(close)
  useEffect(() => { latest.current = close })
  // Before the sheet shows, so going back right away already finds it.
  useLayoutEffect(() => {
    const own = () => latest.current()
    sheets.push(own)
    addStep()
    return () => {
      sheets.splice(sheets.indexOf(own), 1)
      settle()
    }
  }, [])
}
