import { Fragment, type ReactNode } from 'react'
import { Icon } from '../Icon'
import { cityOn, inOrder, route, type City } from '../places/cities'
import { PlaceArt } from '../places/PlaceArt'
import { photoOf } from '../places/PlacePhoto'
import type { Item, OptionGroup } from '../supabase'
import { clock, clockIn, dayAndDate, dayCount, longDay, weekdayOf } from '../time'
import { isBackup } from '../trip/backups'
import { travelTitle } from '../trip/modes'
import { modeIcon, rowOf } from '../trip/ScheduleDay'
import { buildSchedule, curb, departs, hasLeg, lands, type Entry } from '../trip/schedule'
import { length } from '../trip/Timeline'
import type { TripView } from '../trip/view'
import type { Doc } from './DocumentsCard'
import { CATEGORIES, money } from './ExpensesCard'
import { inHome, isPayment, settle, spentEach, type Expense } from './money'
import type { Files } from './printFiles'

// What goes on paper. Nothing here shows on screen (print.css). No text sits on a photo or a
// colored background, because browsers leave backgrounds out unless someone turns them on.

const list = (parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(', ')

const Row = ({ when, icon, title, children }: { when?: ReactNode; icon: Parameters<typeof Icon>[0]['name']; title: ReactNode; children?: ReactNode }) => (
  <tr><td className="papertime">{when}</td><td className="papericon"><Icon name={icon} /></td><td><b>{title}</b>{children}</td></tr>
)

// `broken` holds the photos that wouldn't load, which get a drawing like on screen.
export type ItineraryParts = { groups: OptionGroup[]; broken: Set<string> }

export function ItineraryPaper({ view, groups, broken }: { view: TripView } & ItineraryParts) {
  const { trip, items, flights, cities, cover } = view
  const days = buildSchedule({ days: view.days, items, flights, groups, cities })
  const waiting = items.filter((i) => !i.day && !isBackup(i) && !i.option_group_id)
  const picture = (city: City) => {
    const photo = photoOf(city)
    return photo && !broken.has(photo.url) ? <img className="cover" src={photo.url} alt="" /> : <PlaceArt name={city.name} />
  }
  // A place gets its own photo when you reach it, unless it is already the only one on the cover.
  const own = cities.length > 1 || Boolean(cover)
  const credited = [...new Map(cities.flatMap((c) => { const p = photoOf(c); return p && !broken.has(p.url) ? [[p.url, { ...p, name: c.name }] as const] : [] })).values()]
  let here: City | undefined

  const details = (e: Entry): ReactNode => {
    if (e.type === 'land' || (e.type === 'item' && e.flight)) {
      const f = e.flight!
      const [out, back] = [departs(f), lands(f)]
      const other = out.day === back.day ? '' : `${weekdayOf(e.type === 'land' ? out.day : back.day)} `
      return <p>{e.type === 'land'
        ? list([f.flight_number, `left ${f.from_airport} ${other}${clockIn(f.departs_at, f.from_time_zone)}`, f.to_terminal && `terminal ${f.to_terminal}`])
        : list([f.flight_number, `${f.from_airport} to ${f.to_airport}`, f.from_terminal && `terminal ${f.from_terminal}`, `lands ${other}${clockIn(f.arrives_at, f.to_time_zone)}`])}</p>
    }
    if (e.type !== 'item') return null
    const i = e.item
    // Details added to the event for everyone. Private ones stay off a page that gets passed around.
    const added = (view.documents.rows ?? []).filter((d) => d.item_id === i.id && d.kind === 'note' && d.visibility === 'shared')
    const line = list([
      i.kind === 'lodging' ? i.end_day && `until ${dayAndDate(i.end_day)}` : i.end_time && `until ${clock(i.end_time)}`,
      e.ride && i.travel_minutes !== null && length(i.travel_minutes),
      e.ride?.end === 'to_airport' && `be there by ${clock(curb(e.ride.flight, e.ride.end, e.ride.group).time)}`,
      i.reserved_time && i.reserved_time.slice(0, 5) !== i.start_time?.slice(0, 5) && `booked for ${clock(i.reserved_time)}`, i.optional && 'optional'])
    return <>{line && <p>{line[0]!.toUpperCase() + line.slice(1)}</p>}{i.address && !e.ride && <p>{i.address}</p>}
      {i.notes && <p className="papernotes">{i.notes}</p>}{added.map((d) => <p key={d.id} className="papernotes">{d.body}</p>)}</>
  }
  return (
    <>
      <header className="papercover">
        <h1>{trip.title}</h1>
        <p>{longDay(trip.start_date)} to {longDay(trip.end_date)}, {trip.end_date.slice(0, 4)}</p>
        {cities.length > 0 && route(cities).join(', ') !== trip.title && <p className="paperroute">{route(cities).join(', ')}</p>}
        <div className="collage" data-count={cover ? 1 : Math.min(Math.max(cities.length, 1), 4)}>
          {cover ? <div><img className="cover" src={cover} alt="" /></div>
            : cities.length ? inOrder(cities).slice(0, 4).map((c) => <div key={c.id}>{picture(c)}</div>) : <div><PlaceArt name={trip.title} /></div>}</div>
        {!own && credited.map((p) => <p key={p.url} className="papercredit">Photo: {p.credit}</p>)}
      </header>
      {days.map((d, n) => {
        const city = cityOn(cities, d.day)
        const arrived = city && city.id !== here?.id
        if (city) here = city
        const spare = d.planB.map((i) => i.title).join(', ')
        const photo = photoOf(city)
        return <Fragment key={d.day}>
          <section className="paperday">
            <div className="paperhead">
              {arrived && own && <figure><div>{picture(city)}</div>
                <figcaption><h2>{city.name}</h2>{photo && !broken.has(photo.url) && <p className="papercredit">Photo: {photo.credit}</p>}</figcaption></figure>}
              <h3>{longDay(d.day)}{d.day >= trip.start_date && d.day <= trip.end_date && <small>Day {dayCount(trip.start_date, d.day)}</small>}</h3>
            </div>
            {!d.entries.length && <p>Nothing planned yet.</p>}
            {d.entries.length > 0 && <table><tbody>{d.entries.map((e, at) => {
              const row = rowOf(e, d)
              const leg = e.type === 'item' && hasLeg(d.entries, at) && e.item
              return <Fragment key={e.key}>
                {leg && <Row icon={modeIcon(leg.travel_mode)} title={travelTitle(leg.travel_mode!, leg.title)}>
                  {(leg.travel_minutes || leg.travel_note) && <p>{list([leg.travel_minutes !== null && length(leg.travel_minutes), leg.travel_note])}</p>}</Row>}
                <Row when={e.type === 'layover' ? null : row.route ? null : row.when} icon={row.icon} title={row.title}>
                  {e.type === 'layover' ? <p>{length(e.minutes)}</p> : details(e)}</Row>
              </Fragment>
            })}</tbody></table>}
            {spare && <p className="paperplan"><b>Plan B:</b> {spare}</p>}
          </section>
          {n === days.length - 1 && waiting.length > 0 && <section className="paperday"><h3>No day yet</h3>
            <table><tbody>{waiting.map((i: Item) => <Row key={i.id} icon={i.kind} title={i.title}>{i.address && <p>{i.address}</p>}</Row>)}</tbody></table></section>}
        </Fragment>
      })}
      {credited.length > 0 && <footer className="papercredits"><p>Photos from Wikimedia Commons, cropped to fit:</p>
        {credited.map((p) => <p key={p.url}>{p.name}: {p.credit}. {p.page}</p>)}</footer>}
    </>
  )
}

export function CostsPaper({ view, rows }: { view: TripView; rows: Expense[] }) {
  const { trip, members } = view
  // "You" means nothing on paper.
  const name = (id: string | null) => members.find((m) => m.user_id === id)?.profiles?.display_name ?? 'Former traveler'
  const show = (n: number, currency = trip.home_currency) => money(n, currency)
  const costs = rows.filter((e) => !isPayment(e)).sort((a, b) => a.spent_on.localeCompare(b.spent_on) || a.created_at.localeCompare(b.created_at))
  const payments = rows.filter(isPayment)
  const debts = settle(rows)
  const add = (some: Expense[]) => some.reduce((s, e) => s + inHome(e), 0)
  const types = CATEGORIES.map(([c, label]) => [label, add(costs.filter((e) => e.category === c))] as const).filter(([, n]) => n > 0)
  const payers = (e: Expense) => e.expense_shares.filter((s) => Number(s.paid) > 0).map((s) => name(s.user_id)).join(' and ')
  const Sums = ({ title, lines }: { title: string; lines: (readonly [string, number])[] }) => lines.length === 0 ? null
    : <section className="papersums"><h3>{title}</h3><table><tbody>{lines.map(([label, n]) => <tr key={label}><td>{label}</td><td className="papermoney">{show(n)}</td></tr>)}</tbody></table></section>
  return (
    <>
      <h1>{trip.title}</h1>
      <p>Costs, {longDay(trip.start_date)} to {longDay(trip.end_date)}, {trip.end_date.slice(0, 4)}</p>
      <table className="papercosts">
        <thead><tr><th>Date</th><th>Cost</th><th className="papermoney">Amount</th></tr></thead>
        <tbody>{costs.map((e) => <tr key={e.id}><td className="papertime">{dayAndDate(e.spent_on)}</td>
          <td><b>{e.title}</b><p>{!e.charged ? 'Not paid yet' : list([`${payers(e) || name(null)} paid`, e.settled && 'settled'])}</p>
            {e.currency !== trip.home_currency && <p>{show(Number(e.amount), e.currency)}</p>}
            {e.note && <p className="papernotes">{e.note}</p>}</td>
          <td className="papermoney">{show(inHome(e))}</td></tr>)}
          <tr className="papertotal"><td></td><td><b>Total</b></td><td className="papermoney"><b>{show(add(costs))}</b></td></tr></tbody>
      </table>
      <Sums title="Still owed" lines={debts.map((d) => [`${name(d.from)} owes ${name(d.to)}`, d.amount])} />
      <Sums title="Spent by each person" lines={[...spentEach(rows)].map(([who, n]) => [name(who), n])} />
      <Sums title="By type" lines={types} />
      <Sums title="Paid back" lines={payments.map((e) => [`${dayAndDate(e.spent_on)}, ${name(e.expense_shares.find((s) => Number(s.paid) > 0)?.user_id ?? null)} to ${name(e.expense_shares.find((s) => Number(s.amount) > 0)?.user_id ?? null)}`, inHome(e)])} />
    </>
  )
}

export const FilesPaper = ({ files, rest }: { files: Files; rest: Doc[] }) => (
  <>
    {files.pages.map((p) => <figure key={p.url} className="paperfile"><figcaption>{p.first && p.name}</figcaption><img src={p.url} alt="" /></figure>)}
    {rest.length > 0 && <section><h1>Links and notes</h1>{rest.map((d) => <div key={d.id} className="papernote"><h3>{d.title}</h3>
      {d.url && <p>{d.url}</p>}{d.body && d.body !== d.title && <p className="papernotes">{d.body}</p>}</div>)}</section>}
  </>
)
