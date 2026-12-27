import assert from 'node:assert/strict'
import { test } from 'node:test'
import { handle } from './handler.ts'

const env = { url: 'https://db.test', adminKey: 'sb_secret_test' }
const trip = '00000000-0000-4000-8000-000000000001'

function server(over: { user?: number; owner?: boolean; storage?: number; deleted?: unknown[] } = {}) {
  const calls: { url: string; init: RequestInit }[] = []
  const files: Record<string, string[]> = { 'trip-files': ['a', 'b'], 'trip-photos': ['c'] }
  const http = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init })
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: 'real-user' }, { status: over.user ?? 200 })
    if (url.includes('/trip_members')) return Response.json(over.owner === false ? [] : [{ role: 'owner' }])
    if (url.includes('/rest/v1/trips')) return Response.json(over.deleted ?? [{ id: trip }])
    if (over.storage) return Response.json({}, { status: over.storage })
    const bucket = url.split('/').at(-1)!
    if (url.includes('/object/list/')) return Response.json(files[bucket]!.map((name) => ({ name })))
    files[bucket] = []
    return Response.json([])
  }) as unknown as typeof fetch
  const to = (part: string) => calls.filter((c) => c.url.includes(part))
  return { calls, files, http, to }
}
const ask = (body: unknown = { trip }, headers: Record<string, string> = { authorization: 'Bearer user-token', apikey: 'public' }) =>
  new Request('https://fn.test', { method: 'POST', body: JSON.stringify(body), headers })

test('signed out or expired: nothing is touched', async () => {
  const out = server()
  assert.equal((await handle(ask(undefined, {}), env, out.http)).status, 401)
  assert.equal(out.calls.length, 0)
  const expired = server({ user: 403 })
  assert.equal((await handle(ask(), env, expired.http)).status, 401)
  assert.equal(expired.calls.length, 1)
})
test('not the owner: no file and no trip is touched', async () => {
  const s = server({ owner: false })
  assert.equal((await handle(ask(), env, s.http)).status, 403)
  assert.equal(s.to('/storage/').length + s.to('/rest/v1/trips').length, 0)
})
test('ownership is checked for the signed-in person, whatever the request says', async () => {
  const s = server()
  await handle(ask({ trip, user: 'someone-else' }), env, s.http)
  assert.match(s.to('/trip_members')[0]!.url, /role=eq\.owner&.*user_id=eq\.real-user$/)
})
test('odd input is refused', async () => {
  for (const bad of [{ trip: '' }, { trip: `${trip}/../x` }, { trip: `${trip}&or=(id.neq.x)` }, {}, null]) {
    const s = server()
    assert.equal((await handle(ask(bad), env, s.http)).status, 400)
    assert.equal(s.calls.length, 0)
  }
})
test('files in both buckets go, and only inside this trip', async () => {
  const s = server()
  const res = await handle(ask(), env, s.http)
  assert.deepEqual(await res.json(), { deleted: true, clean: true })
  assert.deepEqual(s.files, { 'trip-files': [], 'trip-photos': [] })
  const removed = s.to('/storage/').filter((c) => c.init.method === 'DELETE').flatMap((c) => JSON.parse(String(c.init.body)).prefixes)
  assert.deepEqual(removed, [`${trip}/a`, `${trip}/b`, `${trip}/c`])
})
test('the trip itself is deleted with the caller\'s rights, never the admin key', async () => {
  const s = server()
  await handle(ask(), env, s.http)
  for (const c of [...s.to('/rest/'), ...s.to('/auth/')]) assert.equal((c.init.headers as Record<string, string>).apikey, 'public')
})
test('storage trouble: the trip stays, so it can be tried again', async () => {
  const s = server({ storage: 500 })
  assert.equal((await handle(ask(), env, s.http)).status, 500)
  assert.equal(s.to('/rest/v1/trips').length, 0)
})
test('the database refuses: reported as a failure', async () => {
  assert.equal((await handle(ask(), env, server({ deleted: [] }).http)).status, 500)
})
