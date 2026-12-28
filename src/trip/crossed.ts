import type { Crossed, Item } from '../supabase'
import type { Entry } from './schedule'

// Which event a row of the day is saved with, and which of that event's rows it is.
// A ride nobody picked yet can't be done.
export function crossOf(e: Entry): { id: string; part: Crossed } | null {
  switch (e.type) {
    case 'item': return { id: e.item.id, part: 'event' }
    case 'bags': case 'checkout': return { id: e.item.id, part: e.type }
    case 'land': return { id: e.flight.item_id, part: 'land' }
    case 'layover': return { id: e.from.item_id, part: 'layover' }
    case 'ride': return null
  }
}
export const isCrossed = (i: Pick<Item, 'crossed'> | undefined, part: Crossed) => Boolean(i?.crossed?.includes(part))
export const withCross = (parts: Crossed[], part: Crossed, on: boolean) => on ? [...new Set([...parts, part])] : parts.filter((p) => p !== part)
