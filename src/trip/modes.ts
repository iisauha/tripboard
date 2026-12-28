import type { TravelMode } from '../supabase'

// The ways to travel, and how each one is named.
const ways: Record<TravelMode, { list: string; name: string }> = {
  walk: { list: 'Walk', name: 'Walk' }, transit: { list: 'Metro, tram or bus', name: 'Transit' }, taxi: { list: 'Taxi or Uber', name: 'Taxi' },
  train: { list: 'Train', name: 'Train' }, drive: { list: 'Drive', name: 'Drive' },
  // Not offered any more, but a saved one keeps its name.
  bike: { list: 'Bike', name: 'Bike' }, ferry: { list: 'Ferry', name: 'Ferry' }, shuttle: { list: 'Shuttle', name: 'Shuttle' },
}
const offered: TravelMode[] = ['walk', 'transit', 'taxi', 'train', 'drive']
export const modeName = (m: TravelMode) => ways[m].name
// The list to pick from. A saved way that is no longer offered stays in it.
export const modeOptions = (now?: TravelMode | null) => [...offered, ...(now && !offered.includes(now) ? [now] : [])].map((m) => [m, ways[m].list, ways[m].name] as const)

export const travelTitle = (mode: TravelMode, place: string, back = false) => `${ways[mode].name} ${back ? 'back ' : ''}to ${place}`
// "Casa Azul" out of "Walk back to Casa Azul". Null for a name someone wrote themselves.
export const placeIn = (title: string) => title.match(new RegExp(`^(?:${Object.values(ways).map((w) => w.name).join('|')}) (?:back )?to (.+)$`))?.[1] ?? null
