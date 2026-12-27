import type { Item } from '../supabase'

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

// Timed stops sort by the clock. A stop without a time keeps `position`, which
// uses the same scale (minutes into the day), so it stays between its neighbors.
// Position 0 means nobody placed it yet, so it goes last.
const sortKey = (i: Item) => (i.start_time ? minutes(i.start_time) : Number(i.position) || Infinity)

export const sortDay = (items: Item[]) => [...items].sort((a, b) => {
  const [x, y] = [sortKey(a), sortKey(b)]
  return x === y ? 0 : x - y
})

// The position that puts an untimed stop right after `afterId`, or first when it is empty.
export function positionAfter(day: Item[], afterId: string) {
  const sorted = sortDay(day)
  const at = sorted.findIndex((i) => i.id === afterId)
  const before = at < 0 ? undefined : sortKey(sorted[at]!)
  const next = sorted[at + 1]
  const after = next ? sortKey(next) : Infinity
  if (before === undefined) return after === Infinity ? 1 : after / 2 || -1
  if (before === Infinity) return 0
  return (after === Infinity ? before + 1 : (before + after) / 2) || 0.001
}

// Minutes short when the trip from the last stop can't fit in the gap, else 0.
export function shortBy(prev: Item | undefined, item: Item) {
  if (!prev?.end_time || !item.start_time || !item.travel_minutes) return 0
  const gap = minutes(item.start_time) - minutes(prev.end_time)
  return gap >= 0 ? Math.max(0, item.travel_minutes - gap) : 0
}
