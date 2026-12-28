import type { Item } from '../supabase'
import { midSentence, shortName } from '../tools/live'
import type { TripView } from './view'

// "Added by Sam", for the top of an event's popup. The database fills in who, so it is right for older
// events too. Nothing when nobody is known, or when you are the only one on the trip.
export function addedBy(view: Pick<TripView, 'members' | 'userId'>, item: Item) {
  if (!item.created_by || view.members.every((m) => m.user_id === item.created_by)) return null
  const known = item.created_by === view.userId || view.members.some((m) => m.user_id === item.created_by)
  return `Added by ${known ? midSentence(shortName(view, item.created_by)) : 'a former traveler'}`
}
