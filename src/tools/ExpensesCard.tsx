import { useState, type FormEvent } from 'react'
import { Badge, Icon, type IconName } from '../Icon'
import { Sheet } from '../Sheet'
import { shortDay, today } from '../time'
import { supabase } from '../supabase'
import type { TripView } from '../trip/view'
import { ExpenseForm } from './ExpenseForm'
import { field, midSentence, nameOf, useRows, useSave } from './live'
import { inHome, isOpen, isPayment, settle, spentEach, type Debt, type Expense, type SplitBy } from './money'
import './tools.css'
import './costs.css'

export const CATEGORIES: [string, string, IconName][] = [
  ['flight', 'Flights', 'flight'], ['lodging', 'Stays', 'lodging'], ['food', 'Food', 'food'], ['activity', 'Activities', 'activity'],
  ['transport', 'Transport', 'transport'], ['shopping', 'Shopping', 'bag'], ['other', 'Other', 'note'],
]
const iconOf = (category: string) => CATEGORIES.find(([c]) => c === category)?.[2] ?? 'wallet'
const COLUMNS = 'id, item_id, title, category, amount, currency, home_rate, spent_on, charged, settled, split_by, created_at, updated_at, expense_shares(user_id, amount, paid, weight)'
const HOW: Record<SplitBy, string> = { equal: 'Split evenly', percent: 'Split by percent', shares: 'Split by shares', amount: 'Split by exact amounts', none: 'Not split' }
type Panel = { cost: string } | { debt: Debt } | { edit?: Expense } | 'total' | 'budget' | 'payments' | null

export const money = (n: number, currency: string) => {
  try { return n.toLocaleString(undefined, { style: 'currency', currency }) } catch { return `${n.toFixed(2)} ${currency}` }
}

// Rows have room for a first name. Two people who share one keep their full names.
function shortName(view: TripView, id: string | null) {
  const full = nameOf(view, id || null)
  if (id === view.userId || !view.members.some((m) => m.user_id === id)) return full
  const first = full.split(' ')[0]!
  return view.members.filter((m) => m.profiles?.display_name.split(' ')[0] === first).length > 1 ? full : first
}
const owes = (view: TripView, d: Debt) => `${shortName(view, d.from)} ${d.from === view.userId ? 'owe' : 'owes'} ${midSentence(shortName(view, d.to))}`

// One line on where a cost stands, like the spreadsheet's Venmo and Settled columns.
function standing(view: TripView, e: Expense, show: (n: number) => string): { text: string; tone?: 'good' | 'open' } {
  if (!e.charged) return { text: 'Not charged yet' }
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
      <section className="card costs">
        <header><Badge name="wallet" /><h2>Balance</h2>
          <button className="cardicon" aria-pressed={hidden} aria-label="Hide amounts" onClick={() => setHidden(!hidden)}><Icon name="eye" /></button></header>
        <ul>
          {debts.map((d) => <li key={d.from + d.to}><button onClick={() => setPanel({ debt: d })}>
            <span className="name">{owes(view, d)}</span><b className="open">{show(d.amount)}</b></button></li>)}
          {!debts.length && costs.some((e) => e.charged) && <li><span className="name good">All settled up</span></li>}
          <li><button onClick={() => setPanel('total')}>
            <span className="name">Total{toPay > 0 && <small>{show(toPay)} not charged yet</small>}</span><b>{show(total)}</b></button></li>
          {payments.length > 0 && <li><button onClick={() => setPanel('payments')}>
            <span className="name">Paid back</span><span className="when">{payments.length} {payments.length === 1 ? 'payment' : 'payments'}</span></button></li>}
        </ul>
        {budget > 0 && <div className="budget">
          <meter min={0} max={budget} high={budget * 0.9} optimum={0} value={Math.min(total, budget)} aria-label="Budget used" />
          <p>{hidden ? 'Budget hidden' : total > budget ? `${show(total - budget)} over the ${show(budget)} budget` : `${show(budget - total)} left of ${show(budget)}`}</p>
        </div>}
      </section>

      <section className="card costs">
        <header><Badge name="checklist" /><h2>Costs</h2>
          {canEdit && <button className="cardicon add" aria-label="Add a cost" onClick={() => setPanel({})}><Icon name="plus" /></button>}</header>
        {costs.length ? <ul>{costs.map((e) => {
          const { text, tone } = standing(view, e, show)
          return <li key={e.id}><button onClick={() => setPanel({ cost: e.id })}><Badge name={iconOf(e.category)} />
            <span className="name">{e.title}<small className={tone}>{text}</small></span><span className="when">{show(inHome(e))}</span></button></li>
        })}</ul> : <p className="empty">Add what's been paid, and what's still to come.</p>}
      </section>

      {spent.size > 0 && <section className="card costs">
        <header><Badge name="people" /><h2>Spent so far</h2></header>
        <ul>{[...spent].map(([who, n]) => <li key={who}><span className="name">{nameOf(view, who || null)}</span><span className="when">{show(n)}</span></li>)}</ul>
      </section>}

      {opened && <CostSheet view={view} cost={opened} show={show} onEdit={() => setPanel({ edit: opened })} onChanged={reload} onClose={close} />}
      {panel === 'total' && <TotalSheet costs={costs} planned={planned} toPay={toPay} budget={budget} canEdit={canEdit} show={show} onBudget={() => setPanel('budget')} onClose={close} />}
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
  const { trip, canEdit } = view
  const { busy, error, save } = useSave()
  const event = view.items.find((i) => i.id === cost.item_id)
  const category = CATEGORIES.find(([c]) => c === cost.category)?.[1]
  const { text, tone } = standing(view, cost, show)
  const place = (id: string | null) => { const at = view.members.findIndex((m) => m.user_id === id); return at < 0 ? Infinity : at }
  const people = [...cost.expense_shares].sort((a, b) => (place(a.user_id) < place(b.user_id) ? -1 : 1))
  const owed = settle([{ ...cost, charged: true, settled: false }]).length > 0
  async function tick(change: { charged: boolean; settled: boolean }) {
    if (await save(() => supabase.from('expenses').update(change).eq('id', cost.id))) onChanged()
  }
  return (
    <Sheet title={cost.title} onClose={onClose}>
      <p className="costline"><b>{show(inHome(cost))}</b><span className={tone}>{text}</span></p>
      <p className="lead">{[category, shortDay(cost.spent_on), event && event.title !== cost.title && event.title,
        cost.currency !== trip.home_currency && `${show(Number(cost.amount), cost.currency)} at ${Number(cost.home_rate)}`].filter(Boolean).join(', ')}</p>
      <ul className="rows">
        <li><label className="inline"><input type="checkbox" role="switch" checked={cost.charged} disabled={busy || !canEdit}
          onChange={(e) => void tick({ charged: e.target.checked, settled: false })} />
          <span className="name">Charged<small>Off while it's still to pay</small></span></label></li>
        {cost.charged && (owed || cost.settled) && <li><label className="inline"><input type="checkbox" role="switch" checked={cost.settled} disabled={busy || !canEdit}
          onChange={(e) => void tick({ charged: true, settled: e.target.checked })} />
          <span className="name">Settled<small>On once this cost is paid back</small></span></label></li>}
      </ul>
      {error && <p role="alert" className="error">{error}</p>}
      <h3 className="over">{HOW[cost.split_by]}</h3>
      <ul className="rows">{people.map((s, i) => (
        <li key={s.user_id ?? i}><span className="name">{nameOf(view, s.user_id)}
          <small>{Number(s.paid) > 0 ? `${cost.charged ? 'Paid' : 'Paying'} ${show(Number(s.paid), cost.currency)}` : cost.charged ? 'Paid nothing' : 'Paying nothing'}</small></span>
          <span className="when">{show(Number(s.amount), cost.currency)}{s.weight !== null && cost.split_by !== 'equal' && ` (${Number(s.weight)}${cost.split_by === 'percent' ? '%' : Number(s.weight) === 1 ? ' share' : ' shares'})`}</span></li>
      ))}</ul>
      {canEdit && <div className="actions"><button className="primary" onClick={onEdit}>Edit</button></div>}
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
      <p className="costline"><b>{show(debt.amount)}</b></p>
      <p className="lead">This is what's left after everything each person has paid. Pay it however you like, such as with Venmo, then mark it here.
        {last ? ' That settles every open cost.' : ''}</p>
      {error && <p role="alert" className="error">{error}</p>}
      {!isHere(debt.from) || !isHere(debt.to)
        ? <p className="hint">Someone here has left the trip. Open each cost and turn on Settled instead.</p>
        : view.canEdit && <div className="actions"><button className="primary" disabled={busy} onClick={() => void pay()}>{busy ? 'Saving…' : 'Mark as paid'}</button></div>}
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
      {view.canEdit && <p className="hint">Undo removes the payment and opens the costs it settled again.</p>}
    </Sheet>
  )
}

function TotalSheet({ costs, planned, toPay, budget, canEdit, show, onBudget, onClose }: {
  costs: Expense[]; planned: Map<string, number>; toPay: number; budget: number; canEdit: boolean; show: Show; onBudget: () => void; onClose: () => void
}) {
  const total = costs.reduce((s, e) => s + inHome(e), 0)
  return (
    <Sheet title="Total" onClose={onClose}>
      <p className="costline"><b>{show(total)}</b></p>
      <ul className="rows">
        <li><span className="name">Charged</span><span className="when">{show(total - toPay)}</span></li>
        <li><span className="name">Not charged yet</span><span className="when">{show(toPay)}</span></li>
        {planned.size > 0 && <li><span className="name">Itinerary prices<small>Per person, not in the total</small></span>
          <span className="when">{[...planned].map(([c, n]) => show(n, c)).join(' + ')}</span></li>}
      </ul>
      {costs.length > 0 && <><h3 className="over">By type</h3>
        <ul className="rows">{CATEGORIES.map(([c, label, icon]) => {
          const sum = costs.filter((e) => e.category === c).reduce((s, e) => s + inHome(e), 0)
          return sum > 0 && <li key={c}><Badge name={icon} /><span className="name">{label}</span><span className="when">{show(sum)}</span></li>
        })}</ul></>}
      {canEdit && <div className="actions"><button onClick={onBudget}>{budget ? 'Change budget' : 'Set a budget'}</button></div>}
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
        <label>Budget for everyone together, in {home_currency}
          <input name="amount" type="number" inputMode="decimal" min="0" max="999999999" step="0.01" defaultValue={budget || ''} /></label>
        <p className="hint">Leave it empty for no budget.</p>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="actions"><button className="primary" disabled={busy}>Save</button></div>
      </form>
    </Sheet>
  )
}
