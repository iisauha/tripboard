// The places a trip visits. The order comes from their dates; places without dates go last.
export type City = {
  id: string; trip_id: string; name: string; arrive_on: string | null; leave_on: string | null; position: number
  // The clock there, or null when nobody has said.
  time_zone: string | null
  // Missing until the database has the photo columns.
  photo_url?: string | null; photo_page?: string | null; photo_credit?: string | null
}

export const inOrder = (cities: City[]) => [...cities].sort((a, b) =>
  (a.arrive_on ?? '9999').localeCompare(b.arrive_on ?? '9999')
  || (a.leave_on ?? '9999').localeCompare(b.leave_on ?? '9999') || a.position - b.position)

// Every place visited that day. A travel day has two: the one you leave, then the one you reach.
export const citiesOn = (cities: City[], day: string) => inOrder(cities).filter((c) =>
  c.arrive_on && c.arrive_on <= day && (c.leave_on ?? c.arrive_on) >= day)

// Where you end that day.
export const cityOn = (cities: City[], day: string) => citiesOn(cities, day).at(-1)

// The place a cover should show: that day's, or the first one until dates are set.
export const coverCity = (cities: City[], day: string) => {
  const that = cityOn(cities, day)
  return that?.photo_url ? that : inOrder(cities).find((c) => c.photo_url) ?? that ?? inOrder(cities)[0]
}

// Starts a new place where the last one ends.
export const nextDates = (cities: City[], start: string, end: string) => {
  const last = inOrder(cities).filter((c) => c.arrive_on).at(-1)
  const from = last ? last.leave_on ?? last.arrive_on! : start
  return { arrive: from < start || from > end ? start : from, leave: end }
}

export const route = (cities: City[]) => inOrder(cities).map((c) => c.name)

// "Barcelona, Madrid, Lisbon" as typed in one box.
export const splitNames = (text: string) =>
  [...new Set(text.split(/[,;\n]/).map((s) => s.trim().slice(0, 120)).filter(Boolean))].slice(0, 12)
