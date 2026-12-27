import { useState, type FormEvent } from 'react'
import { Badge, Icon, type IconName } from '../Icon'
import { Sheet } from '../Sheet'
import { shortDay, today } from '../time'
import { supabase } from '../supabase'
import type { TripView } from '../trip/view'
import { field, midSentence, nameOf, useRows, useSave } from './live'
import { balances, inHome, settle, splitEvenly, type Expense } from './money'
import './tools.css'

const CATEGORIES: [string, string, IconName][] = [
  ['flight', 'Flights', 'flight'], ['lodging', 'Stays', 'lodging'], ['food', 'Food', 'food'], ['activity', 'Activities', 'activity'],
  ['transport', 'Transport', 'transport'], ['shopping', 'Shopping', 'bag'], ['other', 'Other', 'note'],
]
const iconOf = (category: string) => CATEGORIES.find(([c]) => c === category)?.[2] ?? 'wallet'
const COLUMNS = 'id, item_id, title, category, amount, currency, home_rate, spent_on, paid_by, expense_shares(user_id, amount)'
type Panel = 'all' | 'budget' | { edit?: Expense } | null

export const money = (n: number, currency: string) => {
  try { return n.toLocaleString(undefined, { style: 'currency', currency }) } catch { return `${n.toFixed(2)} ${currency}` }
}

export function ExpensesCard({ view }: { view: TripView }) {
  const { trip, canEdit, items } = view
  const { rows, failed, reload } = useRows<Expense>(trip.id, 'expenses', COLUMNS, 'spent_on')
  const budgets = useRows<{ amount: number }>(trip.id, 'trip_budgets', 'amount', 'trip_id')
  const [hidden, setHidden] = useState(false)
  const [panel, setPanel] = useState<Panel>(null)
  if (!rows) return failed ? <Unavailable title="Expenses" icon="wallet" retry={reload} /> : null

  const home = trip.home_currency
  const show = (n: number) => (hidden ? '••••' : money(n, home))
  const spending = rows.filter((e) => e.category !== 'payment')
  const total = spending.reduce((sum, e) => sum + inHome(e), 0)
  const budget = Number(budgets.rows?.[0]?.amount ?? 0)
  const planned = new Map<string, number>()
  // Options nobody picked don't count.
  for (const i of items) if (i.cost_per_person && i.currency && i.plan === 'A' && (i.day || !i.option_group_id)) planned.set(i.currency, (planned.get(i.currency) ?? 0) + Number(i.cost_per_person))
  if (!canEdit && !rows.length && !planned.size) return null

  return (
    <section className="card">
      <header><Badge name="wallet" /><h2>Expenses</h2>
        <button className="cardicon" aria-pressed={hidden} aria-label="Hide amounts" onClick={() => setHidden(!hidden)}><Icon name="eye" /></button></header>
      <ul className="totals">
        {CATEGORIES.map(([c, label, icon]) => {
          const sum = spending.filter((e) => e.category === c).reduce((s, e) => s + inHome(e), 0)
          return sum > 0 && <li key={c}><Badge name={icon} /><span className="name">{label}</span><span className="when">{show(sum)}</span></li>
        })}
        {spending.length > 0 && <li className="total"><b className="name">Total</b><b>{show(total)}</b></li>}
        {planned.size > 0 && <li><Badge name="calendar" /><span className="name">Planned<small>Per person, from the itinerary</small></span>
          <span className="when">{hidden ? '••••' : [...planned].map(([c, n]) => money(n, c)).join(' + ')}</span></li>}
      </ul>
      {budget > 0 && <div className="budget">
        <meter min={0} max={budget} high={budget * 0.9} optimum={0} value={Math.min(total, budget)} aria-label="Budget used" />
        <p>{hidden ? 'Budget hidden' : total > budget ? `${money(total - budget, home)} over the ${money(budget, home)} budget` : `${money(budget - total, home)} left of ${money(budget, home)}`}</p>
      </div>}
      <div className="cardlinks">
        {canEdit && <button className="more" onClick={() => setPanel({})}>Add expense</button>}
        {rows.length > 0 && <button className="more" onClick={() => setPanel('all')}>Settle up</button>}
        {canEdit && <button className="more" onClick={() => setPanel('budget')}>{budget ? 'Change budget' : 'Set budget'}</button>}
      </div>
      {panel === 'all' && <AllExpenses view={view} rows={rows} onEdit={(edit) => setPanel({ edit })} onChanged={reload} onClose={() => setPanel(null)} />}
      {panel === 'budget' && <BudgetForm view={view} budget={budget} onClose={() => setPanel(null)} onSaved={() => { setPanel(null); void budgets.reload() }} />}
      {panel && typeof panel === 'object' && <ExpenseForm view={view} rows={rows} expense={panel.edit}
        onClose={() => setPanel(null)} onSaved={() => { setPanel(null); void reload() }} />}
    </section>
  )
}

export const Unavailable = ({ title, icon, retry }: { title: string; icon: IconName; retry: () => void }) => (
  <section className="card"><header><Badge name={icon} /><h2>{title}</h2></header>
    <p className="empty">Couldn't load this. <button className="more" onClick={() => retry()}>Try again</button></p></section>
)

function AllExpenses({ view, rows, onEdit, onChanged, onClose }: {
  view: TripView; rows: Expense[]; onEdit: (e: Expense) => void; onChanged: () => void; onClose: () => void
}) {
  const { trip, canEdit, userId } = view
  const { busy, error, save } = useSave()
  const home = trip.home_currency
  const debts = settle(rows)
  const mine = (balances(rows).get(userId) ?? 0) / 100
  const isHere = (id: string) => view.members.some((m) => m.user_id === id)

  async function markPaid(d: { from: string; to: string; amount: number }) {
    const ok = await save(() => supabase.rpc('save_expense', {
      p_trip: trip.id, p_id: null, p_title: 'Paid back', p_category: 'payment', p_amount: d.amount, p_currency: home,
      p_home_rate: 1, p_spent_on: today(), p_paid_by: d.from, p_item: null, p_shares: { [d.to]: d.amount },
    }))
    if (ok) onChanged()
  }

  return (
    <Sheet title="Expenses" onClose={onClose}>
      <p className="lead">{mine > 0 ? `You're owed ${money(mine, home)}.` : mine < 0 ? `You owe ${money(-mine, home)}.` : "You're even."}</p>
      {debts.length > 0 && <ul className="rows">{debts.map((d) => (
        <li key={d.from + d.to}><span className="name">{nameOf(view, d.from)} to {midSentence(nameOf(view, d.to))}</span><b>{money(d.amount, home)}</b>
          {canEdit && isHere(d.from) && isHere(d.to) && <button disabled={busy} onClick={() => void markPaid(d)}>Mark paid</button>}</li>
      ))}</ul>}
      {error && <p role="alert" className="error">{error}</p>}
      <h3 className="over">All expenses</h3>
      <ul className="rows">{[...rows].reverse().map((e) => (
        <li key={e.id}><button disabled={!canEdit} onClick={() => onEdit(e)}><Badge name={iconOf(e.category)} />
          <span className="name">{e.title}<small>{shortDay(e.spent_on)}, paid by {midSentence(nameOf(view, e.paid_by))}</small></span>
          <span className="when">{money(Number(e.amount), e.currency)}</span></button></li>
      ))}</ul>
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

function ExpenseForm({ view, rows, expense, onClose, onSaved }: {
  view: TripView; rows: Expense[]; expense?: Expense; onClose: () => void; onSaved: () => void
}) {
  const { trip, members, userId, items } = view
  const { busy, error, setError, save } = useSave()
  const [confirming, setConfirming] = useState(false)
  const home = trip.home_currency
  const lastRate = (c: string) => [...rows].reverse().find((e) => e.currency === c)?.home_rate
  const last = [...rows].reverse().find((e) => e.category !== 'payment')
  const [currency, setCurrency] = useState(expense?.currency ?? last?.currency ?? home)
  const [rate, setRate] = useState(String(expense?.home_rate ?? lastRate(currency) ?? ''))
  const [amount, setAmount] = useState(String(expense?.amount ?? ''))
  // People already on the expense stay listed even if they have left the trip.
  const people = [...new Set([...members.map((m) => m.user_id), ...(expense ? [expense.paid_by, ...expense.expense_shares.map((s) => s.user_id)] : [])])]
    .filter((p): p is string => Boolean(p))
  const [included, setIncluded] = useState<string[]>(expense ? expense.expense_shares.flatMap((s) => s.user_id ?? []) : members.map((m) => m.user_id))
  const even = splitEvenly(Number(amount) || 0, included.length ? included : [userId])
  const wasEven = !expense || (() => {
    const amounts = expense.expense_shares.map((s) => Math.round(Number(s.amount) * 100))
    return Math.max(...amounts) - Math.min(...amounts) <= 1
  })()
  const [custom, setCustom] = useState<Record<string, string> | null>(
    wasEven ? null : Object.fromEntries(expense!.expense_shares.flatMap((s) => (s.user_id ? [[s.user_id, String(s.amount)]] : []))))
  const payment = expense?.category === 'payment'

  function changeCurrency(value: string) {
    const c = value.toUpperCase()
    setCurrency(c)
    setRate(String(lastRate(c) ?? ''))
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const total = Number(amount)
    const shares = custom
      ? Object.fromEntries(people.map((p) => [p, Number(custom[p] || 0)] as const).filter(([, n]) => n > 0))
      : included.length ? even : {}
    const sum = Object.values(shares).reduce((s, n) => s + Math.round(n * 100), 0)
    if (sum === 0) return setError('Choose who shares this.')
    if (sum !== Math.round(total * 100)) return setError(`The shares add up to ${money(sum / 100, currency)}, not ${money(total, currency)}.`)
    if (await save(() => supabase.rpc('save_expense', {
      p_trip: trip.id, p_id: expense?.id ?? null, p_title: field(f, 'title'), p_category: payment ? 'payment' : field(f, 'category'),
      p_amount: total, p_currency: currency, p_home_rate: currency === home ? 1 : Number(rate), p_spent_on: field(f, 'spent_on'),
      p_paid_by: field(f, 'paid_by'), p_item: field(f, 'item') || null, p_shares: shares,
    }))) onSaved()
  }
  async function remove() {
    if (!confirming) return setConfirming(true)
    if (await save(() => supabase.from('expenses').delete().eq('id', expense!.id), "Couldn't delete it. Try again.")) onSaved()
  }

  return (
    <Sheet title={expense ? expense.title : 'Add an expense'} onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <fieldset disabled={busy}>
          <label className="wide">What for<input name="title" required maxLength={200} defaultValue={expense?.title} /></label>
          <label>Amount<input type="number" inputMode="decimal" required min="0.01" max="999999999" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
          <label>Currency<input required pattern="[A-Za-z]{3}" title="Three letters, such as EUR" maxLength={3} value={currency} onChange={(e) => changeCurrency(e.target.value)} /></label>
          {currency !== home && <label className="wide">1 {currency || 'unit'} in {home}
            <input type="number" inputMode="decimal" required min="0.000001" max="9999999" step="any" value={rate} onChange={(e) => setRate(e.target.value)} /></label>}
          {!payment && <label>Type<select name="category" defaultValue={expense?.category ?? 'food'}>
            {CATEGORIES.map(([c, l]) => <option key={c} value={c}>{l}</option>)}</select></label>}
          <label>Date<input name="spent_on" type="date" required defaultValue={expense?.spent_on ?? today()} /></label>
          <label className="wide">Paid by<select name="paid_by" defaultValue={expense?.paid_by ?? userId}>
            {people.map((p) => <option key={p} value={p}>{nameOf(view, p)}</option>)}</select></label>
          {!payment && <label className="wide">Part of the itinerary<select name="item" defaultValue={expense?.item_id ?? ''}>
            <option value="">Not linked</option>{items.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}</select></label>}
        </fieldset>
        <div className="split">
          <h3>{payment ? 'Paid to' : 'Split between'}</h3>
          {!payment && <button type="button" onClick={() => setCustom(custom ? null : Object.fromEntries(Object.entries(even).map(([p, n]) => [p, n.toFixed(2)])))}>
            {custom ? 'Split evenly' : 'Set exact amounts'}</button>}
        </div>
        <ul className="rows">{people.map((p) => (
          <li key={p}>{custom
            ? <label className="inline"><span className="name">{nameOf(view, p)}</span>
              <input type="number" inputMode="decimal" min="0" step="0.01" value={custom[p] ?? ''} onChange={(e) => setCustom({ ...custom, [p]: e.target.value })} /></label>
            : <label className="inline"><input type="checkbox" checked={included.includes(p)}
              onChange={(e) => setIncluded(e.target.checked ? [...included, p] : included.filter((x) => x !== p))} />
              <span className="name">{nameOf(view, p)}</span><span className="when">{included.includes(p) ? money(even[p] ?? 0, currency || home) : ''}</span></label>}</li>
        ))}</ul>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="actions">
          <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          {expense && <button type="button" className="danger" disabled={busy} onClick={() => void remove()}>{confirming ? 'Tap again to delete' : 'Delete'}</button>}
        </div>
      </form>
    </Sheet>
  )
}
