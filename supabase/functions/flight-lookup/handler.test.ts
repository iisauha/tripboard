import assert from 'node:assert/strict'
import { test } from 'node:test'
import { handle } from './handler.ts'
import { parseLegs } from './parse.ts'

const env = { url: 'https://db.test', adminKey: 'sb_secret_test', providerKey: 'provider-test' }
const trip = '00000000-0000-4000-8000-000000000001'
const sample = [{
  number: 'XX 1234', status: 'Expected',
  departure: { airport: { iata: 'JFK', timeZone: 'America/New_York' }, terminal: '4',
    scheduledTime: { utc: '2030-06-05 22:00Z', local: '2030-06-05 18:00-04:00' },
    revisedTime: { utc: '2030-06-05 22:40Z', local: '2030-06-05 18:40-04:00' } },
  arrival: { airport: { iata: 'BCN', timeZone: 'Europe/Madrid' }, terminal: '1',
    scheduledTime: { utc: '2030-06-06 06:00Z', local: '2030-06-06 08:00+02:00' } },
}]

function server(state: string, over: { user?: number; provider?: Response } = {}) {
  const calls: { url: string; init?: RequestInit }[] = []
  const http = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: 'real-user' }, { status: over.user ?? 200 })
    if (url.endsWith('begin_flight_lookup')) return Response.json({ state, results: [] })
    if (url.endsWith('save_flight_lookup')) return new Response(null, { status: 204 })
    return over.provider ?? Response.json(sample)
  }) as unknown as typeof fetch
  return { calls, http, provider: () => calls.filter((c) => c.url.includes('rapidapi')) }
}
const ask = (body: unknown = { trip, number: 'xx 1234', date: '2030-06-05' }, auth: string | null = 'Bearer user-token') =>
  new Request('https://fn.test', { method: 'POST', body: JSON.stringify(body), headers: auth ? { authorization: auth } : {} })

test('signed out: refused before anything else runs', async () => {
  const s = server('go')
  assert.equal((await handle(ask(undefined, null), env, s.http)).status, 401)
  assert.equal(s.calls.length, 0)
})
test('bad or expired sign-in: refused', async () => {
  const s = server('go', { user: 403 })
  assert.equal((await handle(ask(), env, s.http)).status, 401)
  assert.equal(s.calls.length, 1)
})
test('not an editor of the trip: refused, provider never called', async () => {
  const s = server('denied')
  assert.equal((await handle(ask(), env, s.http)).status, 403)
  assert.equal(s.provider().length, 0)
})
test('the user comes from the sign-in, not from the request', async () => {
  const s = server('go')
  await handle(ask({ trip, number: 'XX1234', date: '2030-06-05', p_user: 'someone-else', user: 'someone-else' }), env, s.http)
  const begin = s.calls.find((c) => c.url.endsWith('begin_flight_lookup'))
  assert.equal(JSON.parse(String(begin?.init?.body)).p_user, 'real-user')
})
test('odd input cannot reach the provider address', async () => {
  for (const bad of [{ trip, number: '../../x', date: '2030-06-05' }, { trip, number: 'XX1', date: '2030-06-05/..' }, { trip: 'x', number: 'XX1', date: '2030-06-05' }, null]) {
    const s = server('go')
    assert.equal((await handle(ask(bad), env, s.http)).status, 400)
    assert.equal(s.provider().length, 0)
  }
})
test('saved answer and limit: provider never called', async () => {
  for (const state of ['cached', 'limit']) {
    const s = server(state)
    assert.equal((await handle(ask(), env, s.http)).status, 200)
    assert.equal(s.provider().length, 0)
  }
})
test('found: answer is saved and keys never come back', async () => {
  const s = server('go')
  const res = await handle(ask(), env, s.http)
  const text = await res.text()
  assert.equal(JSON.parse(text).legs[0].from, 'JFK')
  assert.ok(!text.includes(env.adminKey) && !text.includes(env.providerKey))
  assert.ok(s.calls.some((c) => c.url.endsWith('save_flight_lookup')))
  assert.equal(new Headers(s.provider()[0]?.init?.headers).get('authorization'), null)
})
test('provider trouble is reported and not saved', async () => {
  for (const status of [401, 500]) {
    const s = server('go', { provider: new Response('x', { status }) })
    assert.equal((await handle(ask(), env, s.http)).status, 502)
    assert.ok(!s.calls.some((c) => c.url.endsWith('save_flight_lookup')))
  }
})
test('no such flight gives an empty list', async () => {
  const s = server('go', { provider: new Response(null, { status: 204 }) })
  assert.deepEqual(await (await handle(ask(), env, s.http)).json(), { state: 'ok', legs: [] })
})
test('no provider key: says it is off', async () => {
  assert.deepEqual(await (await handle(ask(), { ...env, providerKey: '' }, server('go').http)).json(), { state: 'off' })
})
test('parsing keeps instants and each airport time zone', () => {
  const [leg] = parseLegs(sample, '2030-06-05')
  assert.equal(leg?.departsAt, '2030-06-05T22:00:00.000Z')
  assert.equal(leg?.expectedDepartsAt, '2030-06-05T22:40:00.000Z')
  assert.equal(leg?.fromZone, 'America/New_York')
  assert.equal(leg?.toZone, 'Europe/Madrid')
  assert.equal(leg?.expectedArrivesAt, null)
})
test('parsing survives junk and drops the wrong day', () => {
  assert.deepEqual(parseLegs({ message: 'no' }, '2030-06-05'), [])
  assert.deepEqual(parseLegs([null, 5, {}], '2030-06-05'), [])
  assert.deepEqual(parseLegs(sample, '2030-06-06'), [])
  const odd = parseLegs([{ departure: { airport: { iata: 'JFK', timeZone: 'Not/AZone' }, scheduledTime: { utc: 'soon' } } }], '2030-06-05')
  assert.equal(odd[0]?.fromZone, null)
  assert.equal(odd[0]?.departsAt, null)
})
