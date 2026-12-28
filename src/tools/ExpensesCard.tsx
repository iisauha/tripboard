import { useState, type FormEvent } from 'react'
import { Badge, Icon, type IconName } from '../Icon'
import { Fold } from '../Fold'
import { Sheet } from '../Sheet'
import { Actions, Initial } from '../Form'
import { dayAndDate, shortDay, today } from '../time'
import { supabase } from '../supabase'
import type { TripView } from '../trip/view'
import { ExpenseForm } from './ExpenseForm'
import { field, midSentence, nameOf, useRows, useSave } from './live'
import { cents, inHome, isOpen, isPayment, settle, spentEach, type Debt, type Expense } from './money'
import './tools.css'
import './costs.css'

export const CATEGORIES: [string, string, IconName][] = [
  ['flight', 'Flights', 'flight'], ['lodging', 'Stays', 'lodging'], ['food', 'Food', 'food'], ['activity', 'Activities', 'activity'],
  ['transport', 'Transport', 'transport'], ['shopping', 'Shopping', 'bag'], ['other', 'Other', 'note'],
]
const iconOf = (category: string) => CATEGORIES.find(([c]) => c === category)?.[2] ?? 'wallet'
export const COLUMNS = 'id, item_id, title, category, amount, currency, home_rate, spent_on, charged, settled, split_by, note, created_at, updated_at, expense_shares(user_id, amount, paid, weight)'
type Panel = { cost: string } | { debt: Debt } | { edit?: Expense } | 'total' | 'budget' | 'payments' | null

export const money = (n: number, currency: string) => {
  try { return n.toLocaleString(undefined, { style: 'currency', currency }) } catch { return `${n.toFixed(2)} ${currency}` }
}
// In a line of words, whole amounts go without the cents.
const brief = (n: number, currency: string) => (Number.isInteger(n) ? n.toLocaleString(undefined, { style: 'currency', currency, minimumFractionDigits: 0 }) : money(n, currency))

// Rows have room for a first name. Two people who share one keep their full names.
function shortName(view: TripView, id: string | null) {
  const full = nameOf(view, id || null)
  if (id === view.userId || !view.members.some((m) => m.user_id === id)) return full
  const first = full.split(' ')[0]!
  return view.members.filter((m) => m.profiles?.display_name.split(' ')[0] === first).length > 1 ? full : first
}
const owes = (view: TripView, d: Debt) => `${shortName(view, d.from)} ${d.from === view.userId ? 'owe' : 'owes'} ${midSentence(shortName(view, d.to))}`

// One line on where a cost stands, in the fewest words.
function standing(view: TripView, e: Expense, show: (n: number) => string): { text: string; tone?: 'good' | 'open' } {
  if (!e.charged) return { text: 'Not paid yet' }
  if (e.settled) return { text: 'Settled', tone: 'good' }
  const debts = settle([e])
  if (!debts.length) return { text: 'Nothing owed' }
  if (debts.length === 1) return { text: `${owes(view, debts[0]!)} ${show(debts[0]!.amount)}`, tone: 'open' }
  const add = (some: Debt[]) => show(some.reduce((s, d) => s + d.amount, 0))
  const mine = debts.filter((d) => d.from === view.userId)
  if (mine.length) return { text: `You owe ${add(mine)}`, tone: 'open' }
  const toMe = debts.filter((d) => d.to === view.userId)
  if (toMe.length) return { text: `${toMe.length} ${toMe.length === 1 ? 'person owes' : 'people owe'} you ${add(toMe)}`, tone: 'open' }
  return { text: `${new Set(debts.map((d) => d.from)).size} people owe ${add(debts)}`, tone: 'open' }
}

export function ExpensesCard({ view }: { view: TripView }) {
  const { trip, canEdit, items } = view
  const { rows, failed, reload } = useRows<Expense>(trip.id, 'expenses', COLUMNS, 'spent_on')
  const budgets = useRows<{ amount: number }>(trip.id, 'trip_budgets', 'amount', 'trip_id')
  const [hidden, setHidden] = useState(false)
  const [panel, setPanel] = useState<Panel>(null)
  if (!rows) return failed ? <Unavailable title="Costs" icon="wallet" retry={reload} /> : null

  const home = trip.home_currency
  const show = (n: number, currency = home) => (hidden ? '••••' : money(n, currency))
  const costs = rows.filter((e) => !isPayment(e)).sort((a, b) => a.spent_on.localeCompare(b.spent_on) || a.created_at.localeCompare(b.created_at))
  const payments = rows.filter(isPayment)
  const add = (some: Expense[]) => some.reduce((sum, e) => sum + inHome(e), 0)
  const total = add(costs)
  const toPay = add(costs.filter((e) => !e.charged))
  const budget = Number(budgets.rows?.[0]?.amount ?? 0)
  const debts = settle(rows)
  const words = (n: number) => (hidden ? '••••' : brief(n, home))
  const spent = spentEach(rows)
  const planned = new Map<string, number>()
  // Options nobody picked don't count.
  for (const i of items) if (i.cost_per_person && i.currency && i.plan === 'A' && (i.day || !i.option_group_id)) planned.set(i.currency, (planned.get(i.currency) ?? 0) + Number(i.cost_per_person))
  if (!canEdit && !rows.length && !planned.size) return null

  const close = () => setPanel(null)
  const done = () => { setPanel(null); void reload() }
  const opened = panel && typeof panel === 'object' && 'cost' in panel ? costs.find((e) => e.id === panel.cost) : undefined

  return (
    <>
      {debts.map((d) => (
        <button key={d.from + d.to} className="card debt" onClick={() => setPanel({ debt: d })}>
          <span className="name">{owes(view, d)}</span><b>{show(d.amount)}</b><Icon name="right" /></button>
      ))}
      <section className="card costs">
        <header><Badge name="wallet" /><h2>Costs</h2>
          <button className="costtotal" aria-label={`Total ${show(total)}`} onClick={() => setPanel('total')}>{show(total)}</button>
          {canEdit && <button className="cardicon add" aria-label="Add a cost" onClick={() => setPanel({})}><Icon name="plus" /></button>}</header>
        {costs.length ? <ul>{costs.map((e) => {
          const { text, tone } = standing(view, e, words)
          return <li key={e.id}><button onClick={() => setPanel({ cost: e.id })}><Badge name={iconOf(e.category)} />
            <span className="name">{e.title}<small className={tone}>{text}</small></span><span className="when">{show(inHome(e))}</span></button></li>
        })}</ul> : <p className="empty">No costs yet.</p>}
      </section>

      {opened && <CostSheet view={view} cost={opened} show={show} onEdit={() => setPanel({ edit: opened })} onChanged={reload} onClose={close} />}
      {panel === 'total' && <TotalSheet hidden={hidden} onHide={() => setHidden(!hidden)} paidBack={payments.length} onPayments={() => setPanel('payments')} view={view} spent={spent} costs={costs} planned={planned} toPay={toPay} budget={budget} canEdit={canEdit} show={show} onBudget={() => setPanel('budget')} onClose={close} />}
      {panel === 'budget' && <BudgetForm view={view} budget={budget} onClose={close} onSaved={() => { close(); void budgets.reload() }} />}
      {panel === 'payments' && <PaymentsSheet view={view} payments={payments} show={show} onChanged={reload} onClose={close} />}
      {panel && typeof panel === 'object' && 'debt' in panel && <DebtSheet view={view} debt={panel.debt} rows={rows} last={debts.length === 1} show={show} onSaved={done} onFailed={reload} onClose={close} />}
      {panel && typeof panel === 'object' && !('debt' in panel) && !('cost' in panel) && <ExpenseForm key={panel.edit?.id ?? 'new'} view={view} rows={costs} expense={panel.edit} onClose={close} onSaved={done} />}
    </>
  )
}

export const Unavailable = ({ title, icon, retry }: { title: string; icon: IconName; retry: () => void }) => (
  <section className="card"><header><Badge name={icon} /><h2>{title}</h2></header>
    <p className="empty">Couldn't load this. <button className="more" onClick={() => retry()}>Try again</button></p></section>
)

type Show = (n: number, currency?: string) => string

function CostSheet({ view, cost, show, onEdit, onChanged, onClose }: {
  view: TripView; cost: Expense; show: Show; onEdit: () => void; onChanged: () => void; onClose: () => void
}) {
  const { trip, members, userId, canEdit } = view
  const { busy, error, save } = useSave()
  const place = (id: string | null) => { const at = members.findIndex((m) => m.user_id === id); return id === userId ? -1 : at < 0 ? members.length : at }
  const people = [...cost.expense_shares].sort((a, b) => place(a.user_id) - place(b.user_id))
  const payers = people.filter((s) => Number(s.paid) > 0)
  const debts = settle([cost])
  const shared = people.filter((s) => Number(s.amount) > 0).length
  const mine = cost.split_by === 'equal' && shared === 2 ? 'Your half' : 'Your share'
  const foreign = cost.currency !== trip.home_currency
  const home = (n: number) => show(cents(n * Number(cost.home_rate)) / 100)
  const facts = `${foreign ? `${show(Number(cost.amount), cost.currency)} ` : ''}${cost.charged ? 'on' : 'due'} ${dayAndDate(cost.spent_on)}. ${!cost.charged ? 'Not paid yet'
    : payers.length > 1 ? `${payers.length} people paid` : `${shortName(view, payers[0]?.user_id ?? null)} paid`}.`

  // What someone still owes for this cost, or else their share of it.
  function standsAt(s: Expense['expense_shares'][number]) {
    const owing = debts.filter((d) => d.from === (s.user_id ?? ''))
    if (!owing.length) return home(Number(s.amount))
    const sum = show(owing.reduce((all, d) => all + d.amount, 0))
    const to = owing.length > 1 ? '' : ` ${midSentence(shortName(view, owing[0]!.to))}`
    return `${s.user_id === userId ? 'You owe' : 'Owes'}${to} ${sum}`
  }
  const detail = (s: Expense['expense_shares'][number]) => [
    s.weight !== null && cost.split_by === 'percent' && `${Number(s.weight)}%`,
    s.weight !== null && cost.split_by === 'shares' && `${Number(s.weight)} ${Number(s.weight) === 1 ? 'share' : 'shares'}`,
    cost.charged && payers.length > 1 && Number(s.paid) > 0 && `Paid ${home(Number(s.paid))}`].filter(Boolean).join(', ')

  async function settled(yes: boolean) {
    if (await save(() => supabase.from('expenses').update({ charged: true, settled: yes }).eq('id', cost.id))) onChanged()
  }
  async function iPaid() {
    const amount = Number(cost.amount)
    const weights = cost.expense_shares.flatMap((s) => (s.user_id && s.weight !== null ? [[s.user_id, Number(s.weight)] as const] : []))
    if (await save(() => supabase.rpc('save_expense', {
      p_trip: trip.id, p_id: cost.id, p_title: cost.title, p_category: cost.category, p_amount: amount, p_currency: cost.currency, p_home_rate: Number(cost.home_rate),
      p_spent_on: today(), p_paid_by: userId, p_item: cost.item_id, p_paid: { [userId]: amount }, p_split_by: cost.split_by, p_charged: true,
      p_shares: cost.split_by === 'none' ? { [userId]: amount } : Object.fromEntries(cost.expense_shares.flatMap((s) => (s.user_id && Number(s.amount) > 0 ? [[s.user_id, Number(s.amount)]] : []))),
      p_weights: cost.split_by === 'none' || cost.split_by === 'amount' || !weights.length ? null : Object.fromEntries(weights),
    }))) onChanged()
  }
  // The one thing left to do with this cost, if there is one.
  const next = !cost.charged ? <button className="primary" disabled={busy} onClick={() => void iPaid()}>I paid</button>
    : debts.length ? <button className="primary" disabled={busy} onClick={() => void settled(true)}>Mark settled</button> : null
  return (
    <Sheet title={cost.title} onClose={onClose}>
      <p className="bigcost">{show(inHome(cost))}</p>
      <p className="facts">{facts[0]!.toUpperCase() + facts.slice(1)}{cost.settled && <> <span className="good">Settled.</span></>}</p>
      <ul className="rows sharers">{people.map((s, i) => {
        const more = detail(s)
        return <li key={s.user_id ?? i}><Initial name={s.user_id === userId ? members.find((m) => m.user_id === userId)?.profiles?.display_name || 'You' : nameOf(view, s.user_id)} n={i} />
          <span className="name">{s.user_id === userId ? mine : shortName(view, s.user_id)}{more && <small>{more}</small>}</span>
          <span className="when">{standsAt(s)}</span></li>
      })}</ul>
      {cost.note && <p className="costnote">{cost.note}</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {canEdit && <Actions>{next}<button className={next ? undefined : 'primary'} onClick={onEdit}>Edit</button>
        {cost.settled && <button disabled={busy} onClick={() => void settled(false)}>Not settled</button>}</Actions>}
    </Sheet>
  )
}

function DebtSheet({ view, debt, rows, last, show, onSaved, onFailed, onClose }: {
  view: TripView; debt: Debt; rows: Expense[]; last: boolean; show: Show; onSaved: () => void; onFailed: () => void; onClose: () => void
}) {
  const { busy, error, save } = useSave()
  const isHere = (id: string) => view.members.some((m) => m.user_id === id)
  const open = rows.filter(isOpen)
  async function pay() {
    // The database refuses this if any open cost changed since it was loaded here.
    const ok = await save(() => supabase.rpc('record_payment', {
      p_trip: view.trip.id, p_from: debt.from, p_to: debt.to, p_amount: debt.amount, p_on: today(),
      p_seen: Object.fromEntries(open.map((e) => [e.id, e.updated_at])), p_close: last,
    }), "Couldn't save this. The costs may have just changed, so check the amount and try again.")
    if (ok) onSaved()
    else onFailed()
  }
  return (
    <Sheet title={owes(view, debt)} onClose={onClose}>
      <p className="bigcost">{show(debt.amount)}</p>
      {error && <p role="alert" className="error">{error}</p>}
      {!isHere(debt.from) || !isHere(debt.to)
        ? <p className="hint">Someone left the trip. Mark each cost settled instead.</p>
        : view.canEdit && <Actions><button className="primary" disabled={busy} onClick={() => void pay()}>{busy ? 'Saving…' : 'Mark as paid back'}</button></Actions>}
    </Sheet>
  )
}

function PaymentsSheet({ view, payments, show, onChanged, onClose }: { view: TripView; payments: Expense[]; show: Show; onChanged: () => void; onClose: () => void }) {
  const { busy, error, save } = useSave()
  const [confirming, setConfirming] = useState('')
  async function undo(id: string) {
    if (confirming !== id) return setConfirming(id)
    if (!await save(() => supabase.from('expenses').delete().eq('id', id))) return
    onChanged()
    if (payments.length === 1) onClose()
  }
  return (
    <Sheet title="Paid back" onClose={onClose}>
      <ul className="rows costs">{[...payments].reverse().map((e) => {
        const from = e.expense_shares.find((s) => Number(s.paid) > 0)?.user_id ?? null
        const to = e.expense_shares.find((s) => Number(s.amount) > 0)?.user_id ?? null
        return <li key={e.id}><span className="name">{shortName(view, from)} to {midSentence(shortName(view, to))}<small>{shortDay(e.spent_on)}</small></span>
          <b>{show(inHome(e))}</b>
          {view.canEdit && <button className={confirming === e.id ? 'danger' : undefined} disabled={busy} onClick={() => void undo(e.id)}>{confirming === e.id ? 'Sure?' : 'Undo'}</button>}</li>
      })}</ul>
      {error && <p role="alert" className="error">{error}</p>}
    </Sheet>
  )
}

function TotalSheet({ hidden, onHide, paidBack, onPayments, view, spent, costs, planned, toPay, budget, canEdit, show, onBudget, onClose }: {
  hidden: boolean; onHide: () => void; paidBack: number; onPayments: () => void; view: TripView; spent: Map<string, number>; costs: Expense[]; planned: Map<string, number>; toPay: number; budget: number; canEdit: boolean; show: Show; onBudget: () => void; onClose: () => void
}) {
  const total = costs.reduce((s, e) => s + inHome(e), 0)
  const types = CATEGORIES.map(([c, label]) => [c, label, costs.filter((e) => e.category === c).reduce((s, e) => s + inHome(e), 0)] as const).filter(([, , sum]) => sum > 0)
  return (
    <Sheet title="Total" onClose={onClose}>
      <p className="bigcost">{show(total)}</p>
      {toPay > 0 && <p className="facts">{show(toPay)} not paid yet</p>}
      {budget > 0 && <div className="budget">
        <meter min={0} max={budget} high={budget * 0.9} optimum={0} value={Math.min(total, budget)} aria-label="Budget used" />
        <p>{total > budget ? `${show(total - budget)} over the ${show(budget)} budget` : `${show(budget - total)} left of ${show(budget)}`}</p>
      </div>}
      <ul className="rows slim">
        {[...spent].map(([who, n]) => <li key={who}><span className="name">{nameOf(view, who || null)} spent</span><span className="when">{show(n)}</span></li>)}
        {[...planned].map(([c, n]) => <li key={c}><span className="name">Itinerary, per person</span><span className="when">{show(n, c)}</span></li>)}
      </ul>
      {types.length > 0 && <Fold title="By type" summary={types.map(([, label]) => label).join(', ')}>
        <ul className="rows slim">{types.map(([c, label, sum]) => <li key={c}><span className="name">{label}</span><span className="when">{show(sum)}</span></li>)}</ul></Fold>}
      <div className="sumlinks">{canEdit && <button onClick={onBudget}>{budget ? 'Change budget' : 'Set a budget'}</button>}
        {paidBack > 0 && <button onClick={onPayments}>Paid back ({paidBack})</button>}
        <button aria-pressed={hidden} onClick={onHide}>{hidden ? 'Show amounts' : 'Hide amounts'}</button></div>
    </Sheet>
  )
}

function BudgetForm({ view, budget, onClose, onSaved }: { view: TripView; budget: number; onClose: () => void; onSaved: () => void }) {
  const { busy, error, save } = useSave()
  const { id, home_currency } = view.trip
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const amount = Number(field(new FormData(e.currentTarget), 'amount'))
    const table = supabase.from('trip_budgets')
    if (await save(() => (!amount ? table.delete().eq('trip_id', id)
      : budget ? table.update({ amount }).eq('trip_id', id) : table.insert({ trip_id: id, amount })))) onSaved()
  }
  return (
    <Sheet title="Trip budget" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <label>Budget for everyone, {home_currency}
          <input name="amount" type="number" inputMode="decimal" min="0" max="999999999" step="0.01" defaultValue={budget || ''} placeholder="None" /></label>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="actions"><button className="primary" disabled={busy}>Save</button></div>
      </form>
    </Sheet>
  )
}
