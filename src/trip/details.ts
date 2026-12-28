import type { Flight, Item, OptionGroup } from '../supabase'
import { clock, clockIn, weekdayOf } from '../time.ts'
import { curb, departs, lands, type End, type Entry } from './schedule.ts'

// The line under an event's name: what helps on the day, at most two things. The rest is a tap away.
type Added = { item_id: string | null; kind: 'file' | 'link' | 'note'; title: string; body?: string | null }

const join = (...parts: (string | null | false | undefined)[]) => parts.filter(Boolean).slice(0, 2).join(' · ') || undefined
export const firstLine = (text: string) => text.split('\n').find((l) => l.trim())?.replace(/^\s*[-*•]\s+/, '').trim()
// "Rua das Flores 10" out of the whole address. The place's own name is already above it.
const street = (i: Item) => i.address?.split(',').map((p) => p.trim()).find((p) => p && !i.title.toLowerCase().includes(p.toLowerCase()))
const nights = (i: Item) => (i.day && i.end_day ? Math.round((Date.parse(i.end_day) - Date.parse(i.day)) / 86_400_000) : 0)
const airportTime = (f: Flight, end: End, group?: OptionGroup) => {
  const time = clock(curb(f, end, group).time)
  return end === 'to_airport' ? `Be there by ${time}` : `Out around ${time}`
}

// What someone wrote about it, in its own words.
function written(i: Item, added: Added[]) {
  const note = added.find((d) => d.item_id === i.id && d.kind === 'note')
  return (note && firstLine(note.body || note.title)) || (i.notes ? firstLine(i.notes) : undefined)
}

export function detailOf(e: Entry, added: Added[] = []): string | undefined {
  switch (e.type) {
    case 'item': {
      const { flight: f, ride, item: i } = e
      if (f) return join(f.flight_number, `lands ${lands(f).day === departs(f).day ? '' : `${weekdayOf(lands(f).day)} `}${clockIn(f.arrives_at, f.to_time_zone)}`)
      if (ride) return join(airportTime(ride.flight, ride.end, ride.group), written(i, added))
      return itemDetail(i, added)
    }
    case 'land': return join(e.flight.flight_number, e.flight.to_terminal && `Terminal ${e.flight.to_terminal}`)
    case 'layover': {
      const [from, to] = [e.from.to_terminal, e.to.from_terminal]
      return from && to && from !== to ? `Terminal ${from} to ${to}` : undefined
    }
    case 'bags': case 'checkout': return street(e.item)
    case 'ride': return airportTime(e.flight, e.end, e.group)
  }
}
export function itemDetail(i: Item, added: Added[] = []) {
  // Someone's own words get the whole line.
  const note = written(i, added)
  if (note) return note
  const until = i.start_time && i.end_time && `Until ${clock(i.end_time)}`
  if (i.kind === 'transport') return join(until)
  if (i.kind === 'lodging') return join(nights(i) > 0 && `${nights(i)} ${nights(i) === 1 ? 'night' : 'nights'}`, street(i))
  return join(until, street(i))
}
// A ticket or photo is waiting inside.
export const hasFile = (id: string, added: Added[] = []) => added.some((d) => d.item_id === id && d.kind === 'file')
