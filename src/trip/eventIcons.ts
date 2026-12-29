import type { IconName } from '../Icon'
import type { Item, Kind } from '../supabase'

// The icons an event can have, with the word read aloud for each. The kind's own comes first, and
// is what an event has until someone picks another. In fives, one line of the picker each.
// A new one needs its shape in Icon.tsx and its name in the check on items.icon.
export const iconChoices = {
  food: {
    food: 'Fork and knife', coffee: 'Coffee', tea: 'Tea', croissant: 'Croissant', bread: 'Bread',
    cupcake: 'Cupcake', cake: 'Cake', icecream: 'Ice cream', cookie: 'Cookie', fruit: 'Fruit',
    pizza: 'Pizza', burger: 'Burger', taco: 'Taco', noodles: 'Noodles', rice: 'Rice',
    steak: 'Steak', fish: 'Fish', wine: 'Wine', beer: 'Beer', cocktail: 'Cocktail',
  },
  activity: {
    activity: 'Map', museum: 'Museum', castle: 'Castle', church: 'Church', art: 'Art',
    theater: 'Theater', music: 'Music', party: 'Party', camera: 'Photos', spa: 'Spa',
    beach: 'Beach', swim: 'Swimming', boat: 'Boat', hike: 'Hiking', mountain: 'Mountains',
    park: 'Park', animals: 'Animals', rides: 'Rides', shopping: 'Shopping', sports: 'Sports',
  },
} as const satisfies Partial<Record<Kind, Partial<Record<IconName, string>>>>

export const choicesFor = (kind: Kind) => Object.entries((iconChoices as Partial<Record<Kind, Record<string, string>>>)[kind] ?? {}) as [IconName, string][]
export const kindOf: Partial<Record<string, Kind>> = Object.fromEntries((['food', 'activity'] as const).flatMap((kind) => choicesFor(kind).map(([name]) => [name, kind])))

// What an event shows. A name this version doesn't know, or one of another kind, is ignored.
export const eventIcon = (i: Pick<Item, 'kind' | 'icon'>): IconName => (i.icon && kindOf[i.icon] === i.kind ? i.icon as IconName : i.kind)
