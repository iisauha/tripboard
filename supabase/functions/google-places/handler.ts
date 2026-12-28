// Every Google request goes through here and is counted first by begin_google_call. If that
// count can't be made, Google is not asked. The app falls back to its free search on any
// answer other than "ok".
export type Env = { url: string; adminKey: string; placesKey: string; mapsKey: string }
export type Suggestion = { id: string; name: string; area: string }
export type Answer = { state: 'ok'; suggestions?: Suggestion[]; address?: string; lat?: number; lng?: number; key?: string }
  | { state: 'off' | 'limit' }

const PLACES = 'https://places.googleapis.com/v1/places'
const ORIGINS = ['https://iisauha.github.io', 'http://localhost:5173']
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const kinds = ['suggest', 'place', 'map'] as const
type Kind = typeof kinds[number]

type Predictions = { suggestions?: { placePrediction?: { placeId?: string; structuredFormat?: { mainText?: { text?: string }; secondaryText?: { text?: string } } } }[] }
type Place = { formattedAddress?: string; location?: { latitude?: number; longitude?: number } }

export async function handle(req: Request, env: Env, http: typeof fetch): Promise<Response> {
  const origin = req.headers.get('origin') ?? ''
  const headers = {
    'access-control-allow-origin': ORIGINS.includes(origin) ? origin : ORIGINS[0]!,
    'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
    'access-control-allow-methods': 'POST, OPTIONS',
    'cache-control': 'no-store',
    vary: 'origin',
  }
  const reply = (body: Answer | { error: string }, status = 200) => Response.json(body, { status, headers })

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (req.method !== 'POST') return reply({ error: 'method' }, 405)

  // Supabase Auth confirms who is calling. The caller never gets to name themselves.
  const auth = req.headers.get('authorization') ?? ''
  if (!/^Bearer \S+$/i.test(auth)) return reply({ error: 'signin' }, 401)
  const who = await http(`${env.url}/auth/v1/user`, { headers: { apikey: env.adminKey, authorization: auth } })
  if (!who.ok) return reply({ error: 'signin' }, 401)
  const user = (await who.json() as { id?: unknown }).id
  if (typeof user !== 'string') return reply({ error: 'signin' }, 401)

  const input = await req.json().catch(() => null) as Record<string, unknown> | null
  const kind = kinds.find((k) => k === input?.kind) as Kind | undefined
  const trip = String(input?.trip ?? '')
  const text = String(input?.text ?? '').trim()
  const place = String(input?.place ?? '')
  const session = String(input?.session ?? '')
  const lat = Number(input?.lat ?? NaN), lng = Number(input?.lng ?? NaN)
  const near = Math.abs(lat) <= 90 && Math.abs(lng) <= 180
  if (!kind || !UUID.test(trip)
    || (kind !== 'map' && !UUID.test(session))
    // A web address can hold a private code, so it never reaches Google.
    || (kind === 'suggest' && (text.length < 3 || text.length > 100 || /:\/\/|\bwww\./i.test(text)))
    || (kind === 'place' && !/^[\w-]{10,300}$/.test(place))) return reply({ error: 'input' }, 400)

  if (!(kind === 'map' ? env.mapsKey : env.placesKey)) return reply({ state: 'off' })

  const began = await http(`${env.url}/rest/v1/rpc/begin_google_call`, {
    method: 'POST',
    headers: {
      apikey: env.adminKey, 'content-type': 'application/json',
      // Older projects use a JWT as the server key, which has to be sent twice.
      ...(env.adminKey.startsWith('eyJ') ? { authorization: `Bearer ${env.adminKey}` } : {}),
    },
    body: JSON.stringify({ p_user: user, p_trip: trip, p_kind: kind }),
  })
  if (!began.ok) return reply({ error: 'server' }, 500)
  const state = await began.json() as unknown
  if (state === 'denied') return reply({ error: 'denied' }, 403)
  if (state === 'off' || state === 'limit') return reply({ state })
  if (state !== 'go') return reply({ error: 'server' }, 500)

  if (kind === 'map') return reply({ state: 'ok', key: env.mapsKey })

  // The field lists decide the price. Google's cheapest place lookup covers only these, so
  // adding a field here can cut the free allowance.
  const ask = kind === 'suggest'
    ? http(`${PLACES}:autocomplete`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': env.placesKey,
        'x-goog-fieldmask': 'suggestions.placePrediction.placeId,suggestions.placePrediction.structuredFormat' },
      body: JSON.stringify({ input: text, sessionToken: session, languageCode: 'en',
        ...(near ? { locationBias: { circle: { center: { latitude: lat, longitude: lng }, radius: 30_000 } } } : {}) }),
      signal: AbortSignal.timeout(5_000),
    })
    : http(`${PLACES}/${place}?${new URLSearchParams({ sessionToken: session, languageCode: 'en' })}`, {
      headers: { 'x-goog-api-key': env.placesKey, 'x-goog-fieldmask': 'id,formattedAddress,location' },
      signal: AbortSignal.timeout(5_000),
    })
  try {
    const found = await ask
    if (found.status === 429) return reply({ state: 'limit' })
    if (!found.ok) return reply({ error: 'provider' }, 502)
    if (kind === 'suggest') {
      const { suggestions = [] } = await found.json() as Predictions
      return reply({ state: 'ok', suggestions: suggestions.flatMap(({ placePrediction: p }) => {
        const name = p?.structuredFormat?.mainText?.text
        return p?.placeId && name ? [{ id: p.placeId, name, area: p.structuredFormat?.secondaryText?.text ?? '' }] : []
      }) })
    }
    const { formattedAddress, location } = await found.json() as Place
    return reply({ state: 'ok', address: formattedAddress, lat: location?.latitude, lng: location?.longitude })
  } catch {
    return reply({ error: 'provider' }, 502)
  }
}
