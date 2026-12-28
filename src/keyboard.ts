// Keeps sheets steady while someone types on a phone.
//
// iPhones lay the keyboard, and the bar with arrows above it, over the page. If the field being
// tapped would end up behind them, Safari pushes the whole page up. So the field is moved into
// view first, and only then focused. A sheet always reaches the bottom of the screen, behind the
// keyboard, and `--keyboard` is the empty room at its end. That room is made once, when typing
// starts, and never shrinks while typing goes on.
const root = document.documentElement
const view = window.visualViewport
const phone = matchMedia('((max-width: 699px) or (max-height: 480px)) and (pointer: coarse)')
const calm = matchMedia('(prefers-reduced-motion: reduce)')
const typable = 'textarea:read-write, input:read-write:not([type=checkbox], [type=radio], [type=file], [type=date], [type=time], [type=datetime-local])'
const LABEL = 28
const GAP = 12

let room = 0
// Keyboard and bar cover 45% of an iPhone's screen. The real height replaces this once it is known.
let known = 0

const covered = () => (view && view.scale < 1.01 ? Math.round(window.innerHeight - view.height) : 0)
const typesIn = (e: EventTarget | null): e is HTMLInputElement | HTMLTextAreaElement =>
  e instanceof HTMLElement && e.matches(typable) && Boolean(e.closest('dialog')) && phone.matches
function makeRoom(px: number) {
  room = px
  root.style.setProperty('--keyboard', `${px}px`)
}

// Scrolls inside the sheet only as far as needed. The label shows too.
function keepInView(field: Element) {
  const sheet = field.closest('dialog')!
  const box = field.getBoundingClientRect()
  const top = sheet.querySelector('.sheetbody > header')!.getBoundingClientRect().bottom + LABEL
  const bottom = window.innerHeight - room - GAP
  if (box.top < top) sheet.scrollTop -= top - box.top
  else if (box.bottom > bottom) sheet.scrollTop += Math.min(box.bottom - bottom, box.top - top)
}

function prepare(field: Element) {
  root.dataset.typing = ''
  if (!room) makeRoom(known || Math.round(window.innerHeight * .453))
  keepInView(field)
}

export function stopTyping() {
  delete root.dataset.typing
  // A list or date that opens next stays where it was tapped.
  if (!document.activeElement?.matches('dialog :is(input, select)')) makeRoom(0)
}

const slideFrom = (e: Element, by: number) => {
  if (by && !calm.matches) e.animate([{ translate: `0 ${by}px` }, { translate: '0 0' }], { duration: 280, easing: 'cubic-bezier(.32, .72, 0, 1)' })
}

// For a sheet that opens ready to type in. Call it in an effect, once the sheet is open. The sheet
// goes to its final place first, so the field is in view when it is focused, and then slides in.
export function startTyping(field: HTMLInputElement) {
  const sheet = field.closest('dialog')!
  const lift = typesIn(field)
  if (lift) {
    sheet.getAnimations().forEach((a) => a.finish())
    prepare(field)
  }
  field.focus({ preventScroll: true })
  if (lift) slideFrom(sheet, sheet.getBoundingClientRect().height)
}

let tap: { x: number; y: number; at: number } | null = null
document.addEventListener('touchstart', (e) => {
  const t = e.touches[0]!
  tap = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, at: e.timeStamp } : null
}, { passive: true, capture: true })
document.addEventListener('touchend', (e) => {
  const [field, t] = [e.target, e.changedTouches[0]]
  if (!tap || !t || !typesIn(field) || field === document.activeElement) return
  if (Math.hypot(t.clientX - tap.x, t.clientY - tap.y) > 10 || e.timeStamp - tap.at > 500) return
  const sheet = field.closest('dialog')!
  const [was, scrolled, y] = [sheet.getBoundingClientRect().top, sheet.scrollTop, field.getBoundingClientRect().top]
  prepare(field)
  if (Math.abs(field.getBoundingClientRect().top - y) < 1) return // it stays put, so the phone can place the caret
  e.preventDefault()
  field.focus({ preventScroll: true })
  if (field.selectionStart === 0) field.setSelectionRange(field.value.length, field.value.length)
  // Everything is in place. What is left is showing it as one move, along with the keyboard.
  slideFrom(sheet, was - sheet.getBoundingClientRect().top)
  for (const part of sheet.querySelectorAll('.sheetbody > :not(header)')) slideFrom(part, sheet.scrollTop - scrolled)
}, { passive: false, capture: true })

// The arrows above the keyboard: the next field moves into view before it is focused.
document.addEventListener('focusout', (e) => {
  if (typesIn(e.relatedTarget)) prepare(e.relatedTarget)
  else if (room) window.setTimeout(() => { if (!typesIn(document.activeElement)) stopTyping() }, 100)
})
document.addEventListener('focusin', (e) => { if (typesIn(e.target)) prepare(e.target) })

view?.addEventListener('resize', () => {
  const now = covered()
  if (now < 120) return
  known = now
  if (now > room && 'typing' in root.dataset && typesIn(document.activeElement)) {
    makeRoom(now)
    keepInView(document.activeElement)
  }
})

// If the phone pushes the page anyway, sheets go along, so they stay where they were.
const follow = () => root.style.setProperty('--pushed', `${Math.round(view?.offsetTop ?? 0)}px`)
view?.addEventListener('scroll', follow)
view?.addEventListener('resize', follow)

// With the keyboard open, a drag that has nothing to scroll in the sheet would move the page.
document.addEventListener('touchmove', (e) => {
  if (!room || !e.cancelable || !(e.target instanceof Element) || e.target.matches('textarea')) return
  const sheet = e.target.closest('dialog')
  if (sheet && (e.target === sheet || sheet.scrollHeight <= sheet.clientHeight)) e.preventDefault()
}, { passive: false })
