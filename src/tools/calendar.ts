import type { Flight, Item, Trip } from '../supabase'

// Builds an .ics file any calendar app can import. No booking codes go in it.
const escape = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n')
const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]|\.\d{3}/g, '')
const compact = (s: string) => s.replace(/[-:]/g, '')
const time = (t: string) => compact(t).padEnd(6, '0')
const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

// Calendar lines may be at most 75 bytes. Continuation lines start with a space.
function fold(line: string) {
  const out: string[] = []
  let current = ''
  let size = 0
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length
    if (size + n > 74) { out.push(current); current = ' '; size = 1 }
    current += ch
    size += n
  }
  return [...out, current].join('\r\n')
}

export function calendarFile(trip: Trip, items: Item[], flights: Flight[], now = new Date().toISOString()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Tripboard//Trip//EN', `X-WR-CALNAME:${escape(trip.title)}`]
  for (const i of items) {
    const flight = flights.find((f) => f.item_id === i.id)
    if (i.plan !== 'A' || (!i.day && !flight)) continue
    lines.push('BEGIN:VEVENT', `UID:${i.id}@tripboard`, `DTSTAMP:${stamp(now)}`)
    if (flight) {
      lines.push(`DTSTART:${stamp(flight.departs_at)}`, `DTEND:${stamp(flight.arrives_at)}`,
        `SUMMARY:${escape(`${flight.flight_number} ${flight.from_airport} to ${flight.to_airport}`)}`)
    } else {
      // No time zone on purpose: 9:00 means 9:00 wherever you are.
      // A stay runs until check-out.
      if (i.end_day && i.end_day > i.day!) lines.push(...(i.start_time && i.end_time
        ? [`DTSTART:${compact(i.day!)}T${time(i.start_time)}`, `DTEND:${compact(i.end_day)}T${time(i.end_time)}`]
        : [`DTSTART;VALUE=DATE:${compact(i.day!)}`, `DTEND;VALUE=DATE:${compact(nextDay(i.end_day))}`]))
      else if (i.start_time) lines.push(`DTSTART:${compact(i.day!)}T${time(i.start_time)}`,
        // An end earlier than the start is after midnight.
        i.end_time ? `DTEND:${compact(i.end_time > i.start_time ? i.day! : nextDay(i.day!))}T${time(i.end_time)}` : 'DURATION:PT1H')
      else lines.push(`DTSTART;VALUE=DATE:${compact(i.day!)}`, `DTEND;VALUE=DATE:${compact(nextDay(i.day!))}`)
      lines.push(`SUMMARY:${escape(i.title)}`)
      if (i.address) lines.push(`LOCATION:${escape(i.address)}`)
    }
    const about = [...(i.places ?? []).map((p) => `- ${p.title}`), ...(i.notes ? [i.notes] : [])].join('\n')
    if (about) lines.push(`DESCRIPTION:${escape(about)}`)
    lines.push('END:VEVENT')
    if (i.bags_time) lines.push('BEGIN:VEVENT', `UID:${i.id}-bags@tripboard`, `DTSTAMP:${stamp(now)}`, `DTSTART:${compact(i.day!)}T${time(i.bags_time)}`,
      'DURATION:PT15M', `SUMMARY:${escape(`Drop bags at ${i.title}`)}`, ...(i.address ? [`LOCATION:${escape(i.address)}`] : []), 'END:VEVENT')
  }
  return [...lines, 'END:VCALENDAR', ''].map(fold).join('\r\n')
}
