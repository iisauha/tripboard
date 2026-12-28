import type { Item, OptionGroup } from '../supabase'
import { clock } from '../time.ts'
import { isRide } from './schedule.ts'

// An event and its backups share an option group. The one on a day is the event, and
// the ones without a day are its backups. Airport rides use groups too, in their own way.
export const isBackup = (i: Item) => Boolean(i.option_group_id) && !i.day && !isRide(i)

export const backupsOf = (event: Item, items: Item[]) =>
  !event.option_group_id || !event.day || isRide(event) ? []
    : items.filter((i) => i.option_group_id === event.option_group_id && i.id !== event.id && isBackup(i))

// A reservation someone still has to use or cancel, whether or not its event is on.
export const isHeld = (i: Item) => i.status === 'booked' || Boolean(i.reserved_time)

// What fits on the event's row: "2 backups".
export function backupNote(event: Item, items: Item[]) {
  const count = backupsOf(event, items).length
  return count ? `${count} ${count === 1 ? 'backup' : 'backups'}` : ''
}

export type Choice = { group: OptionGroup; options: Item[] }
// Saved options where nothing has been picked, or whose event was deleted or lost its day.
export function undecided(groups: OptionGroup[], items: Item[]): Choice[] {
  return groups.filter((g) => !g.flight_item_id).flatMap((group) => {
    const options = items.filter((i) => i.option_group_id === group.id)
    return options.length && options.every((i) => !i.day) ? [{ group, options }] : []
  })
}

// They go by their own names. The group's title is the name its event had, which may be deleted.
export function choiceName(options: Item[]) {
  const names = options.map((i) => i.title)
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0] ?? ''
}

// The line under a backup's name.
export const about = (i: Item) => [i.backup_reason, isHeld(i) ? `Booked${i.reserved_time ? ` for ${clock(i.reserved_time)}` : ''}` : clock(i.start_time)].filter(Boolean).join(' · ')
