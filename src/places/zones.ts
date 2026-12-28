import { airportCities, allZones } from '../airports.ts'

export const key = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()
const byCity = new Map<string, string>([
  ...allZones.map((z) => [key(z.split('/').at(-1)!.replaceAll('_', ' ')), z] as const),
  ...airportCities.map(({ city, zone }) => [key(city), zone] as const),
])
const known = new Set(airportCities.map((a) => a.zone))

const regions = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' })
const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
// Country names in English, spelled as key() leaves them.
const countries = new Map(letters.flatMap((a) => letters.map((b) => a + b)).flatMap((c) => {
  const name = regions.of(c)
  return name ? [[key(name), c] as const] : []
}))
function zonesOf(code: string): string[] {
  const place = new Intl.Locale(`und-${code}`) as Intl.Locale & { getTimeZones?: () => string[]; timeZones?: string[] }
  return place.getTimeZones?.() ?? place.timeZones ?? []
}
const inCountry = (name: string) => countries.has(name) ? zonesOf(countries.get(name)!) : []

export const isCountry = (name: string) => countries.has(key(name))
// The countries that use a time zone. Usually one.
export const countriesIn = (zone: string) => [...countries].filter(([, code]) => zonesOf(code).includes(zone)).map(([name]) => name)

// The time zone of a city we know, or of a country with one obvious zone. Otherwise null.
export function guessZone(place: string): string | null {
  const name = key(place)
  const city = byCity.get(name)
  if (city || !name) return city ?? null
  const zones = inCountry(name)
  const usual = zones.filter((z) => known.has(z))
  return zones.length === 1 ? zones[0]! : usual.length === 1 ? usual[0]! : null
}
