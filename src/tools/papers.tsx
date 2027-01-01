import type { ReactElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { iconShape, tint, type IconName } from '../Icon'
import { cityOn, inOrder, route, type City } from '../places/cities'
import { PlaceArt } from '../places/PlaceArt'
import { photoOf } from '../places/PlacePhoto'
import type { Item, OptionGroup } from '../supabase'
import { clock, clockIn, dayAndDate, dayCount, longDay, weekdayOf } from '../time'
import { isBackup } from '../trip/backups'
import { placeText } from '../maps/routes'
import { eventIcon } from '../trip/eventIcons'
import { mapsSearch } from '../trip/links'
import { travelTitle } from '../trip/modes'
import { priorityNames } from '../trip/priorityNames'
import { modeIcon, rowOf } from '../trip/ScheduleDay'
import { setMinutes } from '../trip/ways'
import { buildSchedule, curb, departs, hasLeg, lands, type Entry } from '../trip/schedule'
import { length } from '../trip/Timeline'
import type { TripView } from '../trip/view'
import type { Doc } from './DocumentsCard'
import { CATEGORIES, money } from './ExpensesCard'
import { inHome, isPayment, settle, spentEach, type Expense } from './money'
import { EDGE, INNER, loadFont, Paper, WIDTH, type Look } from './pdf'

// An event with a name of its own is found by its place.
const findable = (i: Item) => (i.place_name ? placeText(i) : `${i.title}, ${i.address}`)

// What goes in each PDF. It holds only what the person can already see in the app.
const QUIET = '#56666b'
const list = (parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(', ')
const dates = ({ trip }: TripView) => `${longDay(trip.start_date)} to ${longDay(trip.end_date)}, ${trip.end_date.slice(0, 4)}`

function load(src: string) {
  return new Promise<HTMLImageElement | null>((done) => {
    const image = new Image()
    // Without this the browser won't let the page be saved once the photo is on it.
    if (/^https?:/.test(src)) image.crossOrigin = 'anonymous'
    image.onload = () => done(image)
    image.onerror = () => done(null)
    window.setTimeout(() => done(null), 15_000)
    image.src = src
  })
}
// The same drawing the app shows for a place without a photo.
async function drawing(art: ReactElement) {
  const box = document.createElement('div')
  const root = createRoot(box)
  flushSync(() => root.render(art))
  const svg = box.querySelector('svg')!
  svg.setAttribute('width', '1200')
  svg.setAttribute('height', '1320')
  const text = new XMLSerializer().serializeToString(svg)
  root.unmount()
  return (await load(`data:image/svg+xml,${encodeURIComponent(text)}`))!
}

// The same colors as the badges in the app.
const COLORS: Partial<Record<IconName, string>> = { flight: '#0a9cf5', lodging: '#b02be6', food: '#f08a00', activity: '#ec1c9c', bag: '#8a5cf0', note: '#6b7679' }
function badge(p: Paper, name: IconName, x: number, y: number) {
  const { path, offset: [dx, dy] } = iconShape(name)
  p.draw((c) => {
    const color = COLORS[tint(name)] ?? '#1f7bf2'
    c.fillStyle = color
    c.globalAlpha = .13
    c.beginPath(); c.arc(x + 12, y + 12, 12, 0, Math.PI * 2); c.fill()
    c.globalAlpha = 1
    c.translate(x + 5, y + 5)
    c.scale(14 / 24, 14 / 24)
    c.translate(-dx, -dy)
    c.fill(new Path2D(path))
  })
}

const TIME = 64
const NAMES = EDGE + TIME + 36
type Line = [text: string, link?: string]
function row(p: Paper, { when, icon, title, lines = [] }: { when?: string; icon: IconName; title: string; lines?: Line[] }) {
  const name: Look = { size: 12, bold: true, x: NAMES, width: WIDTH - EDGE - NAMES }
  const under: Look = { size: 10.5, color: QUIET, x: NAMES, width: WIDTH - EDGE - NAMES }
  p.room(Math.max(24, p.height(title, name) + lines.reduce((s, [text]) => s + p.height(text, under), 0)) + 14)
  const top = p.y
  badge(p, icon, EDGE + TIME, top)
  if (when) { p.y = top + 4; p.text(when, { size: 10.5, width: TIME - 6, color: QUIET }); }
  p.y = top + (lines.length ? 0 : 3.5)
  p.text(title, name)
  for (const [text, link] of lines) p.text(text, { ...under, link, color: link ? '#24505b' : QUIET })
  p.y = Math.max(p.y, top + 24) + 14
}

const insideLines = (i: Item) => (i.places ?? []).map((s): Line => [`• ${s.title}`, placeText(s) ? mapsSearch(placeText(s)) : undefined])

function detailsOf(view: TripView, e: Entry): Line[] {
  if (e.type === 'layover') return [[length(e.minutes)]]
  if (e.type === 'land' || (e.type === 'item' && e.flight)) {
    const f = e.flight!
    const [out, back] = [departs(f), lands(f)]
    const other = out.day === back.day ? '' : `${weekdayOf(e.type === 'land' ? out.day : back.day)} `
    return [[e.type === 'land'
      ? list([f.flight_number, `left ${f.from_airport} ${other}${clockIn(f.departs_at, f.from_time_zone)}`, f.to_terminal && `terminal ${f.to_terminal}`])
      : list([f.flight_number, `${f.from_airport} to ${f.to_airport}`, f.from_terminal && `terminal ${f.from_terminal}`, `lands ${other}${clockIn(f.arrives_at, f.to_time_zone)}`])]]
  }
  if (e.type !== 'item') return []
  const i = e.item
  // Notes added to the event for everyone. Private ones stay out of a file that gets passed around.
  const added = (view.documents.rows ?? []).filter((d) => d.item_id === i.id && d.kind === 'note' && d.visibility === 'shared')
  const line = list([
    i.kind === 'lodging' ? i.end_day && `until ${dayAndDate(i.end_day)}` : i.end_time && `until ${clock(i.end_time)}`,
    e.ride && i.travel_minutes !== null && length(i.travel_minutes),
    e.ride?.end === 'to_airport' && `be there by ${clock(curb(e.ride.flight, e.ride.end, e.ride.group).time)}`,
    i.reserved_time && i.reserved_time.slice(0, 5) !== i.start_time?.slice(0, 5) && `booked for ${clock(i.reserved_time)}`, i.priority && priorityNames[i.priority].toLowerCase()])
  const lines: Line[] = []
  if (line) lines.push([line[0]!.toUpperCase() + line.slice(1)])
  if (i.address && !e.ride) lines.push([i.address, mapsSearch(findable(i))])
  lines.push(...insideLines(i))
  for (const words of [i.notes, ...added.map((d) => d.body)]) if (words?.trim()) lines.push([words.trim()])
  return lines
}

export async function itineraryPaper(view: TripView, groups: OptionGroup[]) {
  const { trip, items, flights, cities, cover } = view
  const ordered = inOrder(cities)
  const days = buildSchedule({ days: view.days, items, flights, groups, cities })
  const waiting = items.filter((i) => !i.day && !isBackup(i) && !i.option_group_id)
    .sort((a, b) => (a.extra_day ?? '9').localeCompare(b.extra_day ?? '9'))
  await loadFont(trip.title + route(cities).join(''))
  let missing = false
  const pictures = new Map(await Promise.all(ordered.map(async (city) => {
    const photo = photoOf(city)
    const image = photo && await load(photo.url)
    if (photo && !image) missing = true
    return [city.id, { image: image ?? await drawing(<PlaceArt name={city.name} />), photo: image ? photo : null }] as const
  })))
  const front = cover ? [await load(cover) ?? await drawing(<PlaceArt name={trip.title} />)]
    : ordered.length ? ordered.slice(0, 4).map((c) => pictures.get(c.id)!.image) : [await drawing(<PlaceArt name={trip.title} />)]
  // A place gets its own photo when you reach it, unless it is already the only one on the cover.
  const own = cities.length > 1 || Boolean(cover)

  const p = new Paper()
  const tall = 540
  const [half, low] = [(WIDTH - 4) / 2, (tall - 4) / 2]
  const boxes = ({
    1: [[0, 0, WIDTH, tall]],
    2: [[0, 0, WIDTH, low], [0, low + 4, WIDTH, low]],
    3: [[0, 0, WIDTH, low], [0, low + 4, half, low], [half + 4, low + 4, half, low]],
    4: [[0, 0, half, low], [half + 4, 0, half, low], [0, low + 4, half, low], [half + 4, low + 4, half, low]],
  } as Record<number, [number, number, number, number][]>)[front.length]!
  front.forEach((image, n) => p.photo(image, ...boxes[n]!))
  const places = route(cities).join(', ')
  // A long name gets smaller letters instead of running off the page.
  const size = [40, 32, 25, 18].find((s) => p.height(trip.title, { size: s, display: true }) < s * 2.4) ?? 14
  p.y = tall + 40
  p.text(trip.title, { size, display: true, align: 'center' })
  p.y += 10
  p.text(dates(view), { size: 13, align: 'center', color: QUIET })
  if (places && places !== trip.title) { p.y += 4; p.text(places, { size: 11, align: 'center', color: QUIET }) }

  const heading = (title: string, side = '') => {
    // Never alone at the bottom of a page.
    p.room(100)
    p.text(title, { size: 15, bold: true, width: INNER - 60 })
    const after = p.y
    p.y -= 18
    p.text(side, { size: 10, align: 'right', color: QUIET })
    p.y = after + 5
    p.rule()
    p.y += 13
  }
  let here: City | undefined
  p.turn()
  for (const d of days) {
    const city = cityOn(cities, d.day)
    if (city && city.id !== here?.id && own) {
      // Across the whole page: at its very top, or below the last place's days if there is room.
      p.room(236 + 150)
      const top = p.y > EDGE ? p.y : 0
      const { image } = pictures.get(city.id)!
      p.photo(image, 0, top, WIDTH, 210)
      p.draw((c) => {
        const shade = c.createLinearGradient(0, top + 90, 0, top + 210)
        shade.addColorStop(0, 'rgb(15 40 48 / 0)')
        shade.addColorStop(1, 'rgb(15 40 48 / .8)')
        c.fillStyle = shade
        c.fillRect(0, top + 90, WIDTH, 120)
      })
      const big = p.height(city.name, { size: 32, display: true }) < 40 ? 32 : 20
      p.y = top + 194 - p.height(city.name, { size: big, display: true })
      p.text(city.name, { size: big, display: true, color: '#fff' })
      p.y = top + 236
    }
    if (city) here = city
    heading(longDay(d.day), d.day >= trip.start_date && d.day <= trip.end_date ? `Day ${dayCount(trip.start_date, d.day)}` : '')
    if (!d.entries.length) { p.text('Nothing planned yet.', { color: QUIET }); p.y += 10 }
    d.entries.forEach((e, at) => {
      const leg = e.type === 'item' && hasLeg(d.entries, at) && e.item
      if (leg) {
        const minutes = setMinutes(d, leg) ?? leg.travel_minutes
        const about = list([minutes !== null && length(minutes), leg.travel_note])
        row(p, { icon: modeIcon(leg.travel_mode), title: travelTitle(leg.travel_mode!, leg.title), lines: about ? [[about]] : [] })
      }
      const r = rowOf(e, d)
      row(p, { when: e.type !== 'layover' && !r.route && typeof r.when === 'string' ? r.when : undefined, icon: r.icon, title: String(r.title), lines: detailsOf(view, e) })
    })
    if (d.planB.length) { p.text(`Plan B: ${d.planB.map((i) => i.title).join(', ')}`, { size: 10.5, color: QUIET }); p.y += 10 }
    p.y += 14
  }
  if (waiting.length) {
    heading('Extras')
    for (const i of waiting) row(p, { icon: eventIcon(i), title: i.title, lines: [...(i.extra_day ? [[`For ${dayAndDate(i.extra_day)}`] as Line] : []), ...(i.address ? [[i.address, mapsSearch(findable(i))] as Line] : []), ...insideLines(i)] })
  }
  // The licences ask for the author's name and a link.
  const credits = ordered.flatMap((c) => { const { photo } = pictures.get(c.id)!; return photo ? [{ name: c.name, ...photo }] : [] })
  if (credits.length) {
    const small: Look = { size: 8, color: QUIET }
    const lines = credits.map((c) => [`${c.name}: ${c.credit}`, c.page] as const)
    p.room(24 + lines.reduce((s, [text]) => s + p.height(text, small), 0))
    p.y += 10
    p.text('Photos from Wikimedia Commons, cropped to fit. Tap one for its page and licence.', small)
    for (const [text, link] of lines) p.text(text, { ...small, link })
  }
  return { pages: await p.render(trip.title, 1), missing }
}

export async function costsPaper(view: TripView, rows: Expense[]) {
  const { trip, members } = view
  // "You" means nothing to someone else reading it.
  const name = (id: string | null) => members.find((m) => m.user_id === id)?.profiles?.display_name ?? 'Former traveler'
  const show = (n: number, currency = trip.home_currency) => money(n, currency)
  const costs = rows.filter((e) => !isPayment(e)).sort((a, b) => a.spent_on.localeCompare(b.spent_on) || a.created_at.localeCompare(b.created_at))
  const add = (some: Expense[]) => some.reduce((s, e) => s + inHome(e), 0)
  const payers = (e: Expense) => e.expense_shares.filter((s) => Number(s.paid) > 0).map((s) => name(s.user_id)).join(' and ')
  await loadFont(trip.title)
  const p = new Paper()
  const MONEY = 110
  const amount = (text: string, y: number, bold = false) => { const after = p.y; p.y = y; p.text(text, { bold, align: 'right', x: WIDTH - EDGE - MONEY, width: MONEY }); p.y = after }

  p.text(trip.title, { size: 28, display: true })
  p.y += 4
  p.text(`Costs, ${dates(view)}`, { color: QUIET })
  p.y += 18
  p.rule()
  p.y += 10
  const [x, width] = [EDGE + 84, INNER - 84 - MONEY - 10]
  for (const e of costs) {
    const lines = [!e.charged ? 'Not paid yet' : list([`${payers(e) || name(null)} paid`, e.settled && 'settled']),
      e.currency !== trip.home_currency && show(Number(e.amount), e.currency), e.note?.trim()].filter((l): l is string => Boolean(l))
    p.room(p.height(e.title, { bold: true, width }) + lines.reduce((s, l) => s + p.height(l, { size: 10, width }), 0) + 10)
    const top = p.y
    amount(show(inHome(e)), top)
    p.text(dayAndDate(e.spent_on), { color: QUIET, width: 80 })
    p.y = top
    p.text(e.title, { bold: true, x, width })
    for (const l of lines) p.text(l, { size: 10, color: QUIET, x, width })
    p.y += 10
  }
  p.room(34)
  p.rule()
  p.y += 9
  amount(show(add(costs)), p.y, true)
  p.text('Total', { bold: true, x, width })

  const sums = (title: string, lines: (readonly [string, number])[]) => {
    if (!lines.length) return
    p.y += 24
    p.room(70)
    p.text(title, { size: 14, bold: true })
    p.y += 6
    for (const [label, n] of lines) {
      const wide = INNER - MONEY - 10
      p.room(p.height(label, { width: wide }) + 5)
      amount(show(n), p.y)
      p.text(label, { width: wide })
      p.y += 5
    }
  }
  sums('Still owed', settle(rows).map((d) => [`${name(d.from)} owes ${name(d.to)}`, d.amount]))
  sums('Spent by each person', [...spentEach(rows)].map(([who, n]) => [name(who), n]))
  sums('By type', CATEGORIES.map(([c, label]) => [label, add(costs.filter((e) => e.category === c))] as const).filter(([, n]) => n > 0))
  sums('Paid back', rows.filter(isPayment).map((e) => [`${dayAndDate(e.spent_on)}, ${name(e.expense_shares.find((s) => Number(s.paid) > 0)?.user_id ?? null)} to ${name(e.expense_shares.find((s) => Number(s.amount) > 0)?.user_id ?? null)}`, inHome(e)]))
  return p.render(`${trip.title}, costs`)
}

// Saved links and notes, on pages after the files.
export async function notesPaper(view: TripView, docs: Doc[]) {
  await loadFont('Links and notes')
  const p = new Paper()
  p.text('Links and notes', { size: 28, display: true })
  for (const d of docs) {
    p.y += 16
    p.room(60)
    p.text(d.title, { size: 12, bold: true })
    if (d.url) p.text(d.url, { size: 10, color: '#24505b', link: d.url })
    if (d.body && d.body !== d.title) p.text(d.body, { color: QUIET })
  }
  return p.render(`${view.trip.title}, links and notes`)
}
