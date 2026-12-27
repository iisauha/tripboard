import { useState, type FormEvent } from 'react'
import { Fold, Folds } from '../Fold'
import { Sheet } from '../Sheet'
import { shortDay, today } from '../time'
import { supabase } from '../supabase'
import type { TripView } from '../trip/view'
import { CATEGORIES, money } from './ExpensesCard'
import { field, nameOf, useSave } from './live'
import { cents, splitBy, splitEvenly, type Expense, type SplitBy } from './money'

const WAYS: [SplitBy, string][] = [['equal', 'Evenly'], ['percent', 'By percent'], ['shares', 'By shares'], ['amount', 'By exact amounts'], ['none', 'Not split']]
const SEVERAL = 'several'
type Typed = Record<string, string>
const numbers = (typed: Typed) => Object.fromEntries(Object.entries(typed).map(([p, v]) => [p, Number(v) || 0]).filter(([, n]) => Number(n) > 0)) as Record<string, number>
const typed = (n: Record<string, number>): Typed => Object.fromEntries(Object.entries(n).map(([p, v]) => [p, v.toFixed(2)]))
const total = (n: Record<string, number>) => Object.values(n).reduce((s, v) => s + cents(v), 0)

export function ExpenseForm({ view, rows, expense, onClose, onSaved }: {
  view: TripView; rows: Expense[]; expense?: Expense; onClose: () => void; onSaved: () => void
}) {
  const { trip, members, userId, items } = view
  const { busy, error, setError, save } = useSave()
  const [confirming, setConfirming] = useState(false)
  const home = trip.home_currency
  const before = expense?.expense_shares ?? []
  // People already on the expense stay listed even if they have left the trip.
  const people = [...new Set([...members.map((m) => m.user_id), ...before.map((s) => s.user_id)])].filter((p): p is string => Boolean(p))
  const take = (of: (s: Expense['expense_shares'][number]) => number | null) =>
    Object.fromEntries(before.flatMap((s) => (s.user_id && Number(of(s)) > 0 ? [[s.user_id, Number(of(s))] as const] : [])))

  const lastRate = (c: string) => [...rows].reverse().find((e) => e.currency === c)?.home_rate
  const [currency, setCurrency] = useState(expense?.currency ?? rows.at(-1)?.currency ?? home)
  const [rate, setRate] = useState(String(expense?.home_rate ?? lastRate(currency) ?? ''))
  const [amount, setAmount] = useState(String(expense?.amount ?? ''))
  const [charged, setCharged] = useState(expense?.charged ?? true)
  const [category, setCategory] = useState(expense?.category ?? 'other')
  const [day, setDay] = useState(expense?.spent_on ?? today())
  const [showSplit, setShowSplit] = useState(false)

  const payers = take((s) => s.paid)
  const [payer, setPayer] = useState(Object.keys(payers).length > 1 ? SEVERAL : Object.keys(payers)[0] ?? userId)
  const [paid, setPaid] = useState<Typed>(typed(payers))

  const [way, setWay] = useState<SplitBy>(expense?.split_by ?? 'equal')
  const [included, setIncluded] = useState<string[]>(expense ? before.flatMap((s) => (s.user_id && (Number(s.amount) > 0 || s.weight) ? [s.user_id] : [])) : members.map((m) => m.user_id))
  const [parts, setParts] = useState<Typed>(way === 'amount' ? typed(take((s) => s.amount)) : Object.fromEntries(Object.entries(take((s) => s.weight)).map(([p, n]) => [p, String(n)])))

  const sum = Number(amount) || 0
  const paidBy = payer === SEVERAL ? numbers(paid) : { [payer]: sum }
  const weights = way === 'equal' ? Object.fromEntries(included.map((p) => [p, 1])) : numbers(parts)
  const shares = way === 'none' ? paidBy : way === 'amount' ? weights : splitBy(sum, weights)
  const show = (n: number) => money(n, currency || home)

  // What each closed section says.
  const sharing = Object.keys(shares)
  const everyone = members.every((m) => sharing.includes(m.user_id))
  const splitLine = way === 'none' ? 'Not split'
    : way === 'equal' ? `Evenly${everyone ? '' : `, ${sharing.map((p) => nameOf(view, p)).join(' and ') || 'nobody yet'}`}`
      : Object.entries(weights).map(([p, n]) => `${nameOf(view, p)} ${way === 'percent' ? `${n}%` : way === 'amount' ? show(n) : n}`).join(', ')
  const detailLine = [!charged && 'Not charged yet', CATEGORIES.find(([c]) => c === category)?.[1], day && shortDay(day), currency].filter(Boolean).join(', ')
  function splitError(message: string) {
    setShowSplit(true)
    setError(message)
  }

  function changeCurrency(value: string) {
    const c = value.toUpperCase()
    setCurrency(c)
    setRate(String(lastRate(c) ?? ''))
  }
  function changePayer(value: string) {
    setPayer(value)
    if (value === SEVERAL) setPaid(typed(splitEvenly(sum, members.map((m) => m.user_id))))
  }
  // A new way starts from an even split between the people already chosen.
  function changeWay(value: SplitBy) {
    const who = Object.keys(shares).length ? Object.keys(shares) : members.map((m) => m.user_id)
    setWay(value)
    setIncluded(who)
    if (value === 'percent') setParts(typed(splitEvenly(100, who)))
    if (value === 'shares') setParts(Object.fromEntries(who.map((p) => [p, '1'])))
    if (value === 'amount') setParts(typed(splitEvenly(sum, who)))
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    if (total(paidBy) !== cents(sum)) return setError(`What people paid adds up to ${show(total(paidBy) / 100)}, not ${show(sum)}.`)
    if (!total(weights) && way !== 'none') return splitError('Choose who shares this.')
    if (way === 'percent' && total(weights) !== 10_000) return splitError(`The percentages add up to ${total(weights) / 100}, not 100.`)
    if (total(shares) !== cents(sum)) return splitError(`The shares add up to ${show(total(shares) / 100)}, not ${show(sum)}.`)
    const main = Object.entries(paidBy).sort(([, a], [, b]) => b - a)[0]![0]
    if (await save(() => supabase.rpc('save_expense', {
      p_trip: trip.id, p_id: expense?.id ?? null, p_title: field(f, 'title'), p_category: category,
      p_amount: sum, p_currency: currency, p_home_rate: currency === home ? 1 : Number(rate), p_spent_on: day,
      p_paid_by: main, p_item: field(f, 'item') || null, p_shares: shares, p_paid: paidBy, p_split_by: way,
      p_weights: way === 'amount' || way === 'none' ? null : weights, p_charged: charged,
    }))) onSaved()
  }
  async function remove() {
    if (!confirming) return setConfirming(true)
    if (await save(() => supabase.from('expenses').delete().eq('id', expense!.id), "Couldn't delete it. Try again.")) onSaved()
  }
  const number = (p: string, values: Typed, set: (v: Typed) => void, unit: string) => (
    <input type="number" inputMode="decimal" min="0" max="999999999" step="0.01" aria-label={`${nameOf(view, p)}, ${unit}`} value={values[p] ?? ''} onChange={(e) => set({ ...values, [p]: e.target.value })} />
  )

  return (
    <Sheet title={expense ? 'Edit cost' : 'Add a cost'} onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} onInput={() => setShowSplit(false)}>
        <fieldset disabled={busy}>
          <label className="wide">What for<input name="title" required maxLength={200} defaultValue={expense?.title} /></label>
          <label>{currency === home ? 'Amount' : `Amount in ${currency}`}<input type="number" inputMode="decimal" required min="0.01" max="999999999" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
          <label>Paid by<select value={payer} onChange={(e) => changePayer(e.target.value)}>
            {people.map((p) => <option key={p} value={p}>{nameOf(view, p)}</option>)}
            {people.length > 1 && <option value={SEVERAL}>Several people</option>}</select></label>
          {payer === SEVERAL && <ul className="rows wide">{people.map((p) => (
            <li key={p}><label className="inline"><span className="name">{nameOf(view, p)}</span>{number(p, paid, setPaid, 'paid')}</label></li>
          ))}</ul>}
          <Folds>
          <Fold title="Split" summary={splitLine} show={showSplit}><div className="fields">
            <select className="wide" aria-label="How to split" value={way} onChange={(e) => changeWay(e.target.value as SplitBy)}>
              {WAYS.map(([w, l]) => <option key={w} value={w}>{l}</option>)}</select>
            {way !== 'none' && <ul className="rows wide">{people.map((p) => (
              <li key={p}>{way === 'equal'
                ? <label className="inline"><input type="checkbox" checked={included.includes(p)}
                  onChange={(e) => setIncluded(e.target.checked ? people.filter((x) => x === p || included.includes(x)) : included.filter((x) => x !== p))} />
                  <span className="name">{nameOf(view, p)}</span><span className="when">{included.includes(p) && sum > 0 ? show(shares[p] ?? 0) : ''}</span></label>
                : <label className="inline"><span className="name">{nameOf(view, p)}{way !== 'amount' && sum > 0 && <small>{show(shares[p] ?? 0)}</small>}</span>
                  {number(p, parts, setParts, way === 'percent' ? 'percent' : way === 'shares' ? 'shares' : 'amount')}</label>}</li>
            ))}</ul>}
          </div></Fold>
          <Fold title="Details" summary={detailLine}><div className="fields">
            <label className="inline wide"><input type="checkbox" role="switch" checked={charged} onChange={(e) => setCharged(e.target.checked)} /><span className="name">Charged</span></label>
            <label>Type<select value={category} onChange={(e) => setCategory(e.target.value)}>
              {CATEGORIES.map(([c, l]) => <option key={c} value={c}>{l}</option>)}</select></label>
            <label>Date<input type="date" required value={day} onChange={(e) => setDay(e.target.value)} /></label>
            <label>Currency<input required pattern="[A-Za-z]{3}" title="Three letters, such as EUR" maxLength={3} value={currency} onChange={(e) => changeCurrency(e.target.value)} /></label>
            {currency !== home && <label>1 {currency || 'unit'} in {home}
              <input type="number" inputMode="decimal" required min="0.000001" max="9999999" step="any" value={rate} onChange={(e) => setRate(e.target.value)} /></label>}
            <label className="wide">Event<select name="item" defaultValue={expense?.item_id ?? ''}>
              <option value="">None</option>{items.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}</select></label>
          </div></Fold>
          </Folds>
        </fieldset>
        {expense?.settled && <p className="hint">Settled, so this won't change who owes whom.</p>}
        {error && <p role="alert" className="error">{error}</p>}
        <div className="actions">
          <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          {expense && <button type="button" className="danger" disabled={busy} onClick={() => void remove()}>{confirming ? 'Tap again to delete' : 'Delete'}</button>}
        </div>
      </form>
    </Sheet>
  )
}
