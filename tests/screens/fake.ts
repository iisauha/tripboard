import { randomUUID } from 'node:crypto'
import type { Page, Route } from '@playwright/test'

// A small stand-in for Supabase, answering only what the app asks for. It keeps rows in
// memory and checks no permissions: supabase/tests covers those against a real Postgres.
export type Row = Record<string, unknown>
type Tables = Record<string, Row[]>

export const ME = '00000000-0000-4000-8000-0000000000aa'
export const FRIEND = '00000000-0000-4000-8000-0000000000bb'
export const TRIP = '00000000-0000-4000-8000-000000000001'

export const trip = (over: Row = {}): Row => ({
  id: TRIP, title: 'Sample trip', start_date: '2030-06-03', end_date: '2030-06-06', home_currency: 'USD', countries: [], ...over,
})
let made = 0
export const item = (over: Row = {}): Row => ({
  id: randomUUID(), trip_id: TRIP, city_id: null, option_group_id: null, kind: 'activity', status: 'idea', title: 'Stop', notes: null,
  address: null, url: null, links: [], day: '2030-06-03', plan: 'A', optional: false, start_time: null, end_time: null, reserved_time: null,
  position: 0, cost_per_person: null, currency: null, cost_estimated: false, travel_mode: null, travel_minutes: null, travel_note: null, after_item_id: null,
  lat: null, lng: null, created_at: new Date(1_900_000_000_000 + ++made).toISOString(), updated_at: `v${made}`, ...over,
})
export const flight = (itemId: unknown, over: Row = {}): Row => ({
  item_id: itemId, trip_id: TRIP, flight_number: 'XX123', from_airport: 'JFK', to_airport: 'LIS',
  from_time_zone: 'America/New_York', to_time_zone: 'Europe/Lisbon', departs_at: '2030-06-03T02:00:00Z', arrives_at: '2030-06-03T09:00:00Z',
  from_terminal: null, to_terminal: null, live_status: null, status_checked_at: null, expected_departs_at: null, expected_arrives_at: null, ...over,
})

// Someone's share of a cost, and what they paid toward it.
export const share = (user_id: string, amount: number, paid = 0, weight: number | null = null): Row => ({ user_id, amount, paid, weight })
export const cost = (title: string, amount: number, shares: Row[], over: Row = {}): Row => ({
  id: randomUUID(), trip_id: TRIP, item_id: null, title, category: 'lodging', amount, currency: 'USD', home_rate: 1, spent_on: '2030-06-03',
  charged: true, settled: false, split_by: 'equal', created_at: '2030-01-01T00:00:00Z', updated_at: randomUUID(), expense_shares: shares, ...over,
})

export async function fake(page: Page, start: Tables = {}, options: { role?: string } = {}) {
  const tables: Tables = {
    trips: [trip()], items: [],
    trip_members: [
      { trip_id: TRIP, user_id: ME, role: options.role ?? 'owner', joined_at: '1', profiles: { display_name: 'Alex Sample' } },
      { trip_id: TRIP, user_id: FRIEND, role: 'editor', joined_at: '2', profiles: { display_name: 'Sam Sample' } },
    ],
    ...start,
  }
  const writes: { method: string; table: string; body: unknown }[] = []
  const state = { tables, writes, broken: false, delay: 0 }
  const user = { id: ME, aud: 'authenticated', role: 'authenticated', email: 'alex@example.com', app_metadata: {}, user_metadata: {}, created_at: '2030-01-01T00:00:00Z' }

  const matches = (row: Row, query: URLSearchParams) => [...query].every(([key, value]) => {
    if (['select', 'order', 'columns', 'limit', 'on_conflict'].includes(key)) return true
    if (value.startsWith('eq.')) return String(row[key]) === value.slice(3)
    if (value.startsWith('in.(')) return value.slice(4, -1).split(',').map((v) => v.replace(/"/g, '')).includes(String(row[key]))
    if (value === 'is.null') return row[key] == null
    throw new Error(`The pretend database doesn't know the filter ${key}=${value}`)
  })

  const calls: Record<string, (args: Row) => unknown> = {
    create_trip: (a) => { const id = randomUUID(); tables.trips!.push(trip({ id, title: a.p_title, start_date: a.p_start, end_date: a.p_end })); tables.trip_members!.push({ ...tables.trip_members![0], trip_id: id }); return id },
    create_invite: () => 'f'.repeat(64),
    choose_option: (a) => {
      const group = tables.option_groups!.find((g) => g.id === a.p_group)!
      for (const i of tables.items!) if (i.option_group_id === group.id) Object.assign(i, i.id === a.p_item ? { day: group.day, start_time: group.start_time } : { day: null, start_time: null })
      group.chosen_item_id = a.p_item
      return null
    },
    // All of it or nothing, like the real one.
    reorder_day: (a) => {
      const changes = a.p_changes as Row[]
      const rows = changes.map((c) => tables.items!.find((i) => i.id === c.id && i.day === a.p_day && i.updated_at === c.seen))
      if (rows.includes(undefined)) throw new Error('Someone changed this day')
      return changes.map(({ seen: _, time_fixed, ...c }, n) => {
        Object.assign(rows[n]!, c, { updated_at: `v${++made}` }, typeof time_fixed === 'boolean' ? { time_fixed } : {})
        return { id: c.id, updated_at: rows[n]!.updated_at }
      })
    },
    trip_reservations: () => tables.reservations ?? [],
    // The same moves as the real functions in the backups migration, without its checks.
    backup_group: (a) => {
      const event = tables.items!.find((i) => i.id === a.p_item)!
      if (event.option_group_id) return event.option_group_id
      const id = randomUUID()
      ;(tables.option_groups ??= []).push({ id, trip_id: TRIP, title: event.title, day: event.day, start_time: event.start_time, chosen_item_id: event.id })
      return event.option_group_id = id
    },
    swap_backup: (a) => {
      const now = tables.items!.find((i) => i.id === a.p_item)!
      const group = tables.option_groups!.find((g) => g.id === now.option_group_id)!
      const before = tables.items!.find((i) => i.id === group.chosen_item_id)
      Object.assign(now, { day: before?.day ?? group.day, fork_id: before?.fork_id ?? null, fork_branch: before?.fork_branch ?? null, start_time: now.start_time ?? (before ?? group).start_time, end_time: now.start_time ? now.end_time : before?.end_time ?? null, plan: before?.plan ?? 'A' })
      if (before && before !== now) Object.assign(before, { day: null, plan: 'A', fork_id: null, fork_branch: null })
      group.chosen_item_id = now.id
      return null
    },
    // And the forks migration.
    start_fork: (a) => {
      const id = randomUUID()
      ;(tables.forks ??= []).push({ id, trip_id: TRIP, day: a.p_day, position: 0, reason: a.p_reason || null, plan: 'A', created_at: String(++made) })
      for (const i of tables.items!) {
        if ((a.p_items as string[]).includes(i.id as string)) Object.assign(i, { fork_id: id, fork_branch: 'A' })
        else if (i.day === a.p_day && i.plan === 'B' && !i.fork_id) Object.assign(i, { fork_id: id, fork_branch: 'B' })
      }
      return id
    },
    save_expense: (a) => {
      const shares = a.p_shares as Row, paid = (a.p_paid ?? { [a.p_paid_by as string]: a.p_amount }) as Row, weights = (a.p_weights ?? {}) as Row
      const saved = { title: a.p_title, category: a.p_category, amount: a.p_amount, currency: a.p_currency, home_rate: a.p_home_rate, spent_on: a.p_spent_on, item_id: a.p_item,
        split_by: a.p_split_by ?? 'amount', charged: a.p_charged ?? true, ...(a.p_note === undefined || a.p_note === null ? {} : { note: a.p_note || null }), updated_at: randomUUID(),
        expense_shares: Object.keys({ ...shares, ...paid }).map((user_id) => ({ user_id, amount: shares[user_id] ?? 0, paid: paid[user_id] ?? 0, weight: weights[user_id] ?? null })) }
      const old = tables.expenses?.find((e) => e.id === a.p_id)
      if (old) return Object.assign(old, saved).id
      const id = randomUUID();
      (tables.expenses ??= []).push({ id, trip_id: a.p_trip, settled: false, created_at: new Date().toISOString(), ...saved })
      return id
    },
    record_payment: (a) => {
      const id = calls.save_expense!({ p_trip: a.p_trip, p_title: 'Paid back', p_category: 'payment', p_amount: a.p_amount, p_currency: 'USD', p_home_rate: 1, p_spent_on: a.p_on, p_paid_by: a.p_from, p_shares: { [a.p_to as string]: a.p_amount } })
      if (a.p_close) tables.expenses!.filter((e) => e.charged).forEach((e) => { e.settled = true })
      return id
    },
  }

  // What the database does by itself after a change to a fork or an event in one.
  function followForks() {
    for (const i of tables.items!) {
      if (!i.fork_id) continue
      const fork = tables.forks?.find((f) => f.id === i.fork_id)
      if (fork) Object.assign(i, { day: fork.day, plan: i.fork_branch === fork.plan ? 'A' : 'B' })
      else Object.assign(i, { fork_id: null, fork_branch: null, day: i.plan === 'B' ? null : i.day, plan: 'A' })
    }
  }

  async function answer(route: Route) {
    const request = route.request()
    const url = new URL(request.url())
    const method = request.method()
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    if (state.delay) await new Promise((done) => setTimeout(done, state.delay))
    if (state.broken) return route.abort('internetdisconnected')
    const send = (body: unknown, status = 200) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) })
    const path = url.pathname
    if (path.startsWith('/auth/v1/logout')) return route.fulfill({ status: 204, headers: cors })
    if (path.startsWith('/auth/v1/')) return send(path.endsWith('/user') ? user : { external: { google: true } })
    if (path.startsWith('/functions/v1/')) {
      const name = path.split('/').at(-1)!
      writes.push({ method, table: name, body: request.postDataJSON() })
      return send(name === 'delete-trip' ? { deleted: true, clean: true } : { state: 'off' })
    }
    if (path.startsWith('/rest/v1/rpc/')) {
      const name = path.split('/').at(-1)!
      const args = (request.postDataJSON() ?? {}) as Row
      if (name !== 'trip_reservations') writes.push({ method, table: name, body: args })
      try { return send(calls[name] ? calls[name](args) : null) } catch (e) { return send({ code: 'P0001', message: (e as Error).message }, 400) }
    }
    // Takes a file in, but keeps nothing to give back.
    if (method === 'POST' && path.startsWith('/storage/v1/object/trip-files/')) return send({ Id: randomUUID(), Key: path.slice(19) })
    if (!path.startsWith('/rest/v1/')) return send({ message: 'not here' }, 404)

    const table = path.split('/').at(-1)!
    const rows = tables[table] ??= []
    const single = request.headers()['accept']?.includes('vnd.pgrst.object')
    const reply = (found: Row[], status = 200) => single ? (found.length === 1 ? send(found[0], status) : send({ code: 'PGRST116', details: `The result contains ${found.length} rows`, message: 'none' }, 406)) : send(found, status)
    if (method === 'GET') {
      const [column, direction] = (url.searchParams.get('order') ?? '').split('.')
      const found = rows.filter((r) => matches(r, url.searchParams))
      if (column) found.sort((a, b) => String(a[column] ?? '').localeCompare(String(b[column] ?? '')) * (direction === 'desc' ? -1 : 1))
      return reply(found)
    }
    const body = request.postDataJSON() as Row | Row[] | null
    writes.push({ method, table, body })
    if (method === 'POST') {
      const added = (Array.isArray(body) ? body : [body!]).map((r) => table === 'items' ? item(r) : { id: randomUUID(), created_at: new Date().toISOString(), created_by: ME, user_id: ME, visibility: 'shared', ...r })
      rows.push(...added)
      followForks()
      return reply(added, 201)
    }
    const hit = rows.filter((r) => matches(r, url.searchParams))
    if (method === 'PATCH') hit.forEach((r) => Object.assign(r, body))
    if (method === 'DELETE') {
      tables[table] = rows.filter((r) => !hit.includes(r))
      // The database lets go of a deleted event the same way.
      if (table === 'items') tables.option_groups?.forEach((g) => { if (hit.some((r) => r.id === g.chosen_item_id)) g.chosen_item_id = null })
    }
    followForks()
    return reply(hit)
  }

  await page.route(/supabase\.co\//, answer)
  await page.routeWebSocket(/supabase\.co\//, () => { /* stays open and quiet */ })
  // No test may depend on, or bother, an outside service.
  await page.route(/openfreemap|komoot|openstreetmap|wikimedia|wikipedia/, (route) => route.abort())
  await page.addInitScript((user) => {
    const part = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '')
    const expires_at = Math.floor(Date.now() / 1000) + 36_000
    const access_token = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: user.id, exp: expires_at, role: 'authenticated' })}.x`
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1')
      localStorage.setItem('sb-pjaahvmvwihttzxvlchu-auth-token', JSON.stringify({ access_token, refresh_token: 'x', token_type: 'bearer', expires_in: 36_000, expires_at, user }))
    }
  }, user)
  return state
}

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' }
