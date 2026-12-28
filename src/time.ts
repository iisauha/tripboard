// Trip dates are plain calendar days. Formatting in UTC stops them shifting by a day.
const DAY = 86_400_000
const asUtc = (d: string) => new Date(`${d}T00:00:00Z`)
const short = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })
const long = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' })
const fullWeekday = new Intl.DateTimeFormat(undefined, { weekday: 'long', timeZone: 'UTC' })
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' })

export const shortDay = (d: string) => short.format(asUtc(d))
export const dayRange = (start: string, end: string) => (start === end ? shortDay(start) : `${shortDay(start)} to ${shortDay(end)}`)
export const longDay = (d: string) => long.format(asUtc(d))
export const weekdayOf = (d: string) => weekday.format(asUtc(d))
export const longWeekday = (d: string) => fullWeekday.format(asUtc(d))
export const dayAndDate = (d: string) => `${weekdayOf(d)}, ${shortDay(d)}`
export const dayCount = (a: string, b: string) => Math.round((+asUtc(b) - +asUtc(a)) / DAY) + 1
export const daysBetween = (a: string, b: string) =>
  Array.from({ length: dayCount(a, b) }, (_, i) => new Date(+asUtc(a) + i * DAY).toISOString().slice(0, 10))

export const today = () => {
  const n = new Date()
  return [n.getFullYear(), n.getMonth() + 1, n.getDate()].map((x) => String(x).padStart(2, '0')).join('-')
}

export function countdown(start: string, end: string) {
  const now = today()
  if (now > end) return 'Finished'
  if (now >= start) return `Day ${dayCount(start, now)}`
  const n = dayCount(now, start) - 1
  return n === 1 ? 'Starts tomorrow' : `Starts in ${n} days`
}

export const clock = (t: string | null) => {
  if (!t) return ''
  const [h, m] = t.split(':')
  return new Date(2000, 0, 1, Number(h), Number(m)).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}
// "12:30 - 1:30". Without AM or PM, so it fits beside a name on a phone.
const bare = (t: string) => {
  const [h, m] = t.split(':')
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).formatToParts(new Date(2000, 0, 1, Number(h), Number(m)))
    .filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim()
}
export const clockRange = (from: string, to: string) => `${bare(from)} - ${bare(to)}`
export const clockIn = (iso: string, timeZone: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone })

export const duration = (from: string, to: string) => {
  const mins = Math.round((+new Date(to) - +new Date(from)) / 60_000)
  return `${Math.floor(mins / 60)}h ${mins % 60}m`
}

function offsetAt(ms: number, timeZone: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(ms).map((x) => [x.type, Number(x.value)]))
  return Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute, p.second) - ms
}

// "2030-06-05T10:00" as read on a clock in that time zone, to a real instant.
export function zonedToIso(local: string, timeZone: string) {
  const wall = Date.parse(`${local}:00Z`)
  const guess = wall - offsetAt(wall, timeZone)
  return new Date(wall - offsetAt(guess, timeZone)).toISOString()
}

// The reverse: an instant as "2030-06-05T10:00" on a clock in that time zone.
export const isoToZoned = (iso: string, timeZone: string) => {
  const ms = Date.parse(iso)
  return new Date(ms + offsetAt(ms, timeZone)).toISOString().slice(0, 16)
}
