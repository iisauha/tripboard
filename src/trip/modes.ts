import type { TravelMode } from '../supabase'

// The ways to travel, and how each one is named.
const ways: Record<TravelMode, { list: string; name: string }> = {
  walk: { list: 'Walk', name: 'Walk' }, transit: { list: 'Metro, tram or bus', name: 'Transit' }, taxi: { list: 'Taxi/Uber', name: 'Taxi/Uber' },
  train: { list: 'Train', name: 'Train' }, drive: { list: 'Drive', name: 'Drive' },
  // Not offered any more, but a saved one keeps its name.
  bike: { list: 'Bike', name: 'Bike' }, ferry: { list: 'Ferry', name: 'Ferry' }, shuttle: { list: 'Shuttle', name: 'Shuttle' },
}
const offered: TravelMode[] = ['walk', 'transit', 'taxi', 'train', 'drive']
export const modeName = (m: TravelMode) => ways[m].name
// The button that adds it. Uber is a name, so it keeps its capital.
export const addMode = (m: TravelMode) => `Add ${m === 'taxi' ? modeName(m) : modeName(m).toLowerCase()}`
// The list to pick from. A saved way that is no longer offered stays in it.
export const modeOptions = (now?: TravelMode | null) => [...offered, ...(now && !offered.includes(now) ? [now] : [])].map((m) => [m, ways[m].list, ways[m].name] as const)

export const travelTitle = (mode: TravelMode, place: string, back = false) => `${ways[mode].name} ${back ? 'back ' : ''}to ${place}`
// Saved before taxis were called Taxi/Uber.
export const freshTitle = (title: string) => title.replace(/^Taxi (?=(back )?to )/, `${ways.taxi.name} `)
// "Casa Azul" out of "Walk back to Casa Azul". Null for a name someone wrote themselves.
export const placeIn = (title: string) => freshTitle(title).match(new RegExp(`^(?:${Object.values(ways).map((w) => w.name).join('|')}) (?:back )?to (.+)$`))?.[1] ?? null
