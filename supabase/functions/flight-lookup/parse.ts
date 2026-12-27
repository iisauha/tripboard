// Turns AeroDataBox's answer into the few fields Tripboard needs.
// Nothing is trusted: anything missing or misshapen becomes null.
export type Leg = {
  number: string
  from: string | null
  to: string | null
  departsAt: string | null
  arrivesAt: string | null
  expectedDepartsAt: string | null
  expectedArrivesAt: string | null
  fromZone: string | null
  toZone: string | null
  fromTerminal: string | null
  toTerminal: string | null
  status: string | null
}

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === 'object' ? v as Obj : {})
const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

const code = (v: unknown) => {
  const c = text(v, 10)
  return c && /^[A-Z]{3}$/.test(c) ? c : null
}

const zone = (v: unknown) => {
  const z = text(v, 64)
  if (!z) return null
  try { new Intl.DateTimeFormat('en', { timeZone: z }); return z } catch { return null }
}

// The provider writes "2030-06-05 14:00Z".
const instant = (v: unknown) => {
  const s = text(obj(v).utc, 40)
  if (!s) return null
  const ms = Date.parse(s.replace(' ', 'T'))
  return Number.isNaN(ms) ? null : new Date(ms).toISOString()
}

// The calendar day at the airport, from "2030-06-05 10:00-04:00".
const localDay = (v: unknown) => text(obj(v).local, 40)?.slice(0, 10) ?? null

export function parseLegs(body: unknown, date: string): Leg[] {
  if (!Array.isArray(body)) return []
  return body.slice(0, 20).flatMap((raw) => {
    const f = obj(raw)
    const dep = obj(f.departure)
    const arr = obj(f.arrival)
    const day = localDay(dep.scheduledTime)
    // A search by day can also return yesterday's flight that lands today.
    if (day && day !== date) return []
    const leg: Leg = {
      number: text(f.number, 12) ?? '',
      from: code(obj(dep.airport).iata),
      to: code(obj(arr.airport).iata),
      departsAt: instant(dep.scheduledTime),
      arrivesAt: instant(arr.scheduledTime),
      expectedDepartsAt: instant(dep.revisedTime),
      expectedArrivesAt: instant(arr.revisedTime),
      fromZone: zone(obj(dep.airport).timeZone),
      toZone: zone(obj(arr.airport).timeZone),
      fromTerminal: text(dep.terminal, 20),
      toTerminal: text(arr.terminal, 20),
      status: text(f.status, 40),
    }
    return leg.from || leg.to ? [leg] : []
  })
}
