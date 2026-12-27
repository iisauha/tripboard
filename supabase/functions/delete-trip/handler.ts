export type Env = { url: string; adminKey: string }

const ORIGINS = ['https://iisauha.github.io', 'http://localhost:5173']
const BUCKETS = ['trip-files', 'trip-photos']
const PAGE = 1000

// The trip owner can't see other people's private files, so the app can't remove
// them. This function can. The admin key is used for storage only, and only after
// the database has confirmed, with the caller's own rights, that they own the trip.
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

  const auth = req.headers.get('authorization') ?? ''
  const apikey = req.headers.get('apikey') ?? ''
  if (!/^Bearer \S+$/i.test(auth) || !apikey) return reply({ error: 'signin' }, 401)
  const asCaller = { apikey, authorization: auth }
  const input = await req.json().catch(() => null) as { trip?: unknown } | null
  const trip = String(input?.trip ?? '').toLowerCase()
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(trip)) return reply({ error: 'input' }, 400)

  try {
    const who = await http(`${env.url}/auth/v1/user`, { headers: asCaller })
    if (!who.ok) return reply({ error: 'signin' }, 401)
    const user = (await who.json() as { id?: unknown }).id
    if (typeof user !== 'string') return reply({ error: 'signin' }, 401)

    const owned = await http(`${env.url}/rest/v1/trip_members?select=role&role=eq.owner&trip_id=eq.${trip}&user_id=eq.${encodeURIComponent(user)}`, { headers: asCaller })
    if (!owned.ok) return reply({ error: 'server' }, 500)
    if ((await owned.json() as unknown[]).length !== 1) return reply({ error: 'denied' }, 403)

    // Files first: if this stops halfway, the trip is still there and deleting it again finishes the job.
    await clearFiles(trip, env, http)
    const gone = await http(`${env.url}/rest/v1/trips?id=eq.${trip}&select=id`, {
      method: 'DELETE', headers: { ...asCaller, prefer: 'return=representation' },
    })
    if (!gone.ok || (await gone.json() as unknown[]).length !== 1) return reply({ error: 'server' }, 500)
    // Anything uploaded in between. No new files can arrive once the trip is gone.
    const clean = await clearFiles(trip, env, http).then(() => true, () => false)
    return reply({ deleted: true, clean })
  } catch {
    return reply({ error: 'server' }, 500)
  }
}

async function clearFiles(trip: string, env: Env, http: typeof fetch) {
  const headers = {
    apikey: env.adminKey, 'content-type': 'application/json',
    // Older projects use a JWT as the server key, which has to be sent twice.
    ...(env.adminKey.startsWith('eyJ') ? { authorization: `Bearer ${env.adminKey}` } : {}),
  }
  const send = async (method: string, path: string, body: unknown) => {
    const res = await http(`${env.url}/storage/v1/object/${path}`, { method, headers, body: JSON.stringify(body) })
    if (!res.ok) throw new Error(`Storage answered ${res.status}`)
    return res.json() as Promise<unknown>
  }
  for (const bucket of BUCKETS) {
    for (let round = 0; ; round++) {
      const found = await send('POST', `list/${bucket}`, { prefix: trip, limit: PAGE }) as { name: string }[]
      if (!found.length) break
      if (round === 5) throw new Error('Files are still there')
      await send('DELETE', bucket, { prefixes: found.map((f) => `${trip}/${f.name}`) })
    }
  }
}
