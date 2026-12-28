import assert from 'node:assert/strict'
import { test } from 'node:test'
import { handle } from './handler.ts'

const env = { url: 'https://db.test', adminKey: 'sb_secret_test', placesKey: 'places-test', mapsKey: 'maps-test' }
const trip = '00000000-0000-4000-8000-000000000001', session = '00000000-0000-4000-8000-000000000002'
const place = 'ChIJ_sample-place'
const suggest = { kind: 'suggest', trip, session, text: 'sample caf', lat: 41, lng: 2 }

function server(state: unknown, over: { user?: number; count?: number; google?: () => Response } = {}) {
  const calls: { url: string; init?: RequestInit }[] = []
  const http = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: 'real-user' }, { status: over.user ?? 200 })
    if (url.endsWith('begin_google_call')) return Response.json(state, { status: over.count ?? 200 })
    if (over.google) return over.google()
    return Response.json(url.includes(':autocomplete')
      ? { suggestions: [{ placePrediction: { placeId: place, structuredFormat: { mainText: { text: 'Sample Cafe' }, secondaryText: { text: 'Sampletown' } } } }, { queryPrediction: {} }] }
      : { formattedAddress: '1 Main St, Sampletown', location: { latitude: 41, longitude: 2 } })
  }) as unknown as typeof fetch
  return { calls, http, google: () => calls.filter((c) => c.url.includes('googleapis')) }
}
const ask = (body: unknown, auth: string | null = 'Bearer user-token') =>
  new Request('https://fn.test', { method: 'POST', body: JSON.stringify(body), headers: auth ? { authorization: auth } : {} })

test('signed out or a bad sign-in: Google is never asked', async () => {
  const out = server('go'), bad = server('go', { user: 403 })
  assert.equal((await handle(ask(suggest, null), env, out.http)).status, 401)
  assert.equal(out.calls.length, 0)
  assert.equal((await handle(ask(suggest), env, bad.http)).status, 401)
  assert.equal(bad.calls.length, 1)
})
test('switched off, at the limit, not on the trip, or the count failing: Google is never asked', async () => {
  for (const kind of [suggest, { kind: 'place', trip, session, place }, { kind: 'map', trip }]) {
    for (const [state, count, status] of [['off', 200, 200], ['limit', 200, 200], ['denied', 200, 403], [null, 200, 500], ['go', 500, 500]] as const) {
      const s = server(state, { count })
      const res = await handle(ask(kind), env, s.http)
      assert.equal(res.status, status)
      assert.equal(s.google().length, 0)
      assert.ok(!(await res.text()).includes('maps-test'))
    }
  }
})
test('without a key it is off, and nothing is counted', async () => {
  const s = server('go')
  assert.deepEqual(await (await handle(ask(suggest), { ...env, placesKey: '' }, s.http)).json(), { state: 'off' })
  assert.equal(s.calls.length, 1)
})
test('odd input and web addresses never reach Google', async () => {
  for (const bad of [null, { ...suggest, kind: 'photo' }, { ...suggest, text: 'ab' }, { ...suggest, text: 'x'.repeat(101) }, { ...suggest, trip: 'x' }, { ...suggest, session: '' },
    { ...suggest, text: 'https://example.com/a?code=1' }, { kind: 'place', trip, session, place: '../../secrets' }, { kind: 'place', trip, session, place: `${place}?fields=*` }]) {
    const s = server('go')
    assert.equal((await handle(ask(bad), env, s.http)).status, 400)
    assert.equal(s.calls.length, 1)
  }
})
test('one counted request each, for the user who signed in, asking only for the cheapest fields', async () => {
  const s = server('go')
  assert.deepEqual(await (await handle(ask({ ...suggest, p_user: 'someone-else' }), env, s.http)).json(), { state: 'ok', suggestions: [{ id: place, name: 'Sample Cafe', area: 'Sampletown' }] })
  assert.deepEqual(await (await handle(ask({ kind: 'place', trip, session, place }), env, s.http)).json(), { state: 'ok', address: '1 Main St, Sampletown', lat: 41, lng: 2 })
  const counted = s.calls.filter((c) => c.url.endsWith('begin_google_call')).map((c) => JSON.parse(String(c.init?.body)))
  assert.deepEqual(counted, [{ p_user: 'real-user', p_trip: trip, p_kind: 'suggest' }, { p_user: 'real-user', p_trip: trip, p_kind: 'place' }])
  assert.equal(s.google().length, 2)
  assert.equal(new Headers(s.google()[1]!.init?.headers).get('x-goog-fieldmask'), 'id,formattedAddress,location')
})
test('the map key is handed out only after counting, and the search key never', async () => {
  const s = server('go')
  const text = await (await handle(ask({ kind: 'map', trip }), env, s.http)).text()
  assert.deepEqual(JSON.parse(text), { state: 'ok', key: 'maps-test' })
  assert.equal(s.calls.length, 2)
})
test("Google's own limit counts as a limit, and its errors never leak", async () => {
  const at = async (google: () => Response) => (await handle(ask(suggest), env, server('go', { google }).http))
  assert.deepEqual(await (await at(() => new Response(null, { status: 429 }))).json(), { state: 'limit' })
  assert.deepEqual(await (await at(() => new Response('key places-test is bad', { status: 403 }))).json(), { error: 'provider' })
  assert.equal((await at(() => { throw new Error('down') })).status, 502)
})
