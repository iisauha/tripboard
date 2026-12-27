import { BASE } from './base'
import { savesInProgress } from './supabase'

// Every push to main publishes a new build. This notices it while the app is open and
// moves to it by reloading, because an installed app can stay open for days.
const CHECK_EVERY = 5 * 60_000
const IDLE = 60_000 // nobody has touched the screen for this long
const TRIED = 'tripboard.update'

const inUse = appFiles(document)
const typed = new Map<Field, string>()
let next = '' // the files of a newer build, once one is found
let lastTouch = 0 // zero right after opening or coming back, so an update can go straight in
let checking = false
const listeners = new Set<() => void>()

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement

// The build's file names hold a hash of their contents, so they work as a version.
function appFiles(page: Document) {
  return [...page.querySelectorAll('script[src], link[rel=stylesheet]')]
    .map((e) => e.getAttribute('src') ?? e.getAttribute('href') ?? '')
    .filter((path) => path.startsWith(`${BASE}/assets/index-`)).sort().join(' ')
}

const isField = (e: unknown): e is Field =>
  e instanceof HTMLTextAreaElement || e instanceof HTMLSelectElement
  || (e instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit'].includes(e.type))

// True when a reload could lose something: an open form, typed text or a save on its way.
export function wouldLoseWork() {
  for (const field of typed.keys()) if (!field.isConnected) typed.delete(field)
  return savesInProgress() > 0
    || document.querySelector('dialog[open]') !== null
    || [...typed].some(([field, before]) => field.value !== before)
}

export function reloadNow() {
  if (!next || wouldLoseWork()) return
  sessionStorage.setItem(TRIED, `${Date.now()} ${next}`)
  window.location.reload()
}

function reloadIfQuiet() {
  if (!next || document.visibilityState !== 'visible' || Date.now() - lastTouch < IDLE) return
  // If the last reload still brought the old build, wait before trying again.
  const [when, ...files] = (sessionStorage.getItem(TRIED) ?? '').split(' ')
  if (files.join(' ') === next && Date.now() - Number(when) < CHECK_EVERY) return
  reloadNow()
}

async function check() {
  if (checking || !navigator.onLine || document.visibilityState !== 'visible') return
  checking = true
  try {
    // The changing address skips copies kept along the way.
    const response = await fetch(`${BASE}/?check=${Date.now()}`, { cache: 'no-store' })
    if (!response.ok) return
    const files = appFiles(new DOMParser().parseFromString(await response.text(), 'text/html'))
    const found = files && files !== inUse ? files : ''
    if (found !== next) { next = found; listeners.forEach((l) => l()) }
    reloadIfQuiet()
  } catch {
    // No connection. The next check will do.
  } finally {
    checking = false
  }
}

export function watchForUpdates() {
  if (!inUse) return // the dev server updates itself
  const touched = () => { lastTouch = Date.now() }
  for (const event of ['pointerdown', 'keydown', 'wheel', 'touchmove']) window.addEventListener(event, touched, { passive: true, capture: true })
  document.addEventListener('focusin', (e) => { if (isField(e.target) && !typed.has(e.target)) typed.set(e.target, e.target.value) })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void check()
    else lastTouch = 0
  })
  window.addEventListener('pageshow', (e) => { if (e.persisted) void check() })
  window.addEventListener('online', () => void check())
  // A part loaded later is gone once a new build replaces it.
  window.addEventListener('vite:preloadError', () => void check())
  window.setInterval(() => void check(), CHECK_EVERY)
  window.setInterval(reloadIfQuiet, 15_000)
  void check()
}

export const updateReady = () => next !== ''
export function onUpdateFound(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
