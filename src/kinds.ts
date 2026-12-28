import type { Kind } from './supabase'

// The one word for each kind of event, the same on every button, title and list.
export const kindNames: Record<Kind, string> = {
  activity: 'Activity', food: 'Food', transport: 'Travel', lodging: 'Stay', flight: 'Flight', note: 'Note',
}
