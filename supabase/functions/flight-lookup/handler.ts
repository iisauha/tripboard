import { parseLegs, type Leg } from './parse.ts'

export type Env = { url: string; adminKey: string; providerKey: string }

const HOST = 'aerodatabox.p.rapidapi.com'
const ORIGINS = ['https://iisauha.github.io', 'http://localhost:5173']

type Begin = { state: 'denied' | 'cached' | 'limit' | 'go'; results?: unknown }

export async function handle(req: Request, env: Env, http: typeof fetch): Promise<Response> {
  const origin = req.headers.get('origin') ?? ''
  const headers = {
    'access-control-allow-origin': ORIGINS.includes(origin) ? origin : ORIGINS[0]!,
    'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
    'access-control-allow-methods': 'POST, OPTIONS',
    'cache-control': 'no-store',
    vary: 'origin',
  }
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers })

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (req.method !== 'POST') return reply({ error: 'method' }, 405)

  // Supabase Auth confirms who is calling. The caller never gets to name themselves.
  const auth = req.headers.get('authorization') ?? ''
  if (!/^Bearer \S+$/i.test(auth)) return reply({ error: 'signin' }, 401)
  const who = await http(`${env.url}/auth/v1/user`, { headers: { apikey: env.adminKey, authorization: auth } })
  if (!who.ok) return reply({ error: 'signin' }, 401)
  const user = (await who.json() as { id?: unknown }).id
  if (typeof user !== 'string') return reply({ error: 'signin' }, 401)

  const input = await req.json().catch(() => null) as { trip?: unknown; number?: unknown; date?: unknown } | null
  const trip = String(input?.trip ?? '')
  const number = String(input?.number ?? '').toUpperCase().replace(/[\s-]+/g, '')
  const date = String(input?.date ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(trip) || !/^[A-Z0-9]{2,3}[0-9]{1,4}[A-Z]?$/.test(number)
    || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return reply({ error: 'input' }, 400)

  if (!env.providerKey) return reply({ state: 'off' })

  const rpc = (name: string, args: unknown) => http(`${env.url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: env.adminKey, 'content-type': 'application/json',
      // Older projects use a JWT as the server key, which has to be sent twice.
      ...(env.adminKey.startsWith('eyJ') ? { authorization: `Bearer ${env.adminKey}` } : {}),
    },
    body: JSON.stringify(args),
  })

  const began = await rpc('begin_flight_lookup', { p_user: user, p_trip: trip, p_number: number, p_date: date })
  if (!began.ok) return reply({ error: 'server' }, 500)
  const begin = await began.json() as Begin
  if (begin.state === 'denied') return reply({ error: 'denied' }, 403)
  if (begin.state === 'limit') return reply({ state: 'limit' })
  if (begin.state === 'cached') return reply({ state: 'ok', legs: begin.results })
  if (begin.state !== 'go') return reply({ error: 'server' }, 500)

  let legs: Leg[]
  try {
    const found = await http(`https://${HOST}/flights/number/${number}/${date}?dateLocalRole=Departure`, {
      headers: { 'x-rapidapi-host': HOST, 'x-rapidapi-key': env.providerKey },
      signal: AbortSignal.timeout(10_000),
    })
    if (found.status === 429) return reply({ state: 'limit' })
    if (found.status === 204 || found.status === 404) legs = []
    else if (found.ok) legs = parseLegs(await found.json(), date)
    else return reply({ error: 'provider' }, 502)
  } catch {
    return reply({ error: 'provider' }, 502)
  }
  // A failed save only costs a repeat lookup later, so the answer still goes out.
  await rpc('save_flight_lookup', { p_number: number, p_date: date, p_results: legs }).catch(() => null)
  return reply({ state: 'ok', legs })
}
