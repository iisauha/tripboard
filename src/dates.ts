// Trip dates are plain calendar days. Formatting in UTC stops them shifting by a day.
const fmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })
const asUtc = (d: string) => new Date(`${d}T00:00:00Z`)

export const dateRange = (start: string, end: string) =>
  `${fmt.format(asUtc(start))} to ${fmt.format(asUtc(end))}, ${end.slice(0, 4)}`

export const dayCount = (start: string, end: string) =>
  Math.round((asUtc(end).getTime() - asUtc(start).getTime()) / 86_400_000) + 1
