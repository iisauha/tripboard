import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Actions, Ask, Delete, Pick, PickDate, SelectPill, TextPill } from '../Form'
import { startTyping } from '../keyboard'
import { Sheet } from '../Sheet'
import { dayAndDate, today } from '../time'
import { supabase, type Item } from '../supabase'
import type { TripView } from '../trip/view'
import { money } from './ExpensesCard'
import { nameOf, useSave } from './live'
import { cents, splitBy, splitEvenly, type Expense, type SplitBy } from './money'

// "Some people" is an even split too. It only opens the list of who.
type Way = SplitBy | 'some'
const WAYS: [way: Way, label: string, short?: string][] = [['equal', 'Evenly'], ['some', 'Evenly between some people', 'Some people'], ['percent', 'By percent'], ['shares', 'By shares'], ['amount', 'Exact amounts'], ['none', 'Not split']]
const SEVERAL = 'several', NOBODY = 'nobody', OTHER = 'other'
const COMMON = ['USD', 'EUR', 'GBP', 'CHF', 'JPY', 'CAD', 'AUD', 'MXN', 'SEK', 'NOK', 'DKK', 'ISK', 'PLN', 'CZK', 'HUF', 'RON', 'TRY', 'MAD', 'AED', 'INR', 'THB', 'KRW', 'CNY', 'HKD', 'SGD', 'NZD', 'BRL', 'ZAR']
const typeOf = (kind: Item['kind']) => (kind === 'note' ? 'other' : kind)
type Typed = Record<string, string>
const numbers = (typed: Typed) => Object.fromEntries(Object.entries(typed).map(([p, v]) => [p, Number(v) || 0]).filter(([, n]) => Number(n) > 0)) as Record<string, number>
const typed = (n: Record<string, number>): Typed => Object.fromEntries(Object.entries(n).map(([p, v]) => [p, v.toFixed(2)]))
const total = (n: Record<string, number>) => Object.values(n).reduce((s, v) => s + cents(v), 0)

export function ExpenseForm({ view, rows, expense, onClose, onSaved }: {
  view: TripView; rows: Expense[]; expense?: Expense; onClose: () => void; onSaved: () => void
}) {
  const { trip, members, userId, items } = view
  const { busy, error, setError, save } = useSave()
  const [more, setMore] = useState(Boolean(expense))
  const home = trip.home_currency
  // A new cost starts with its amount.
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => { if (!expense) startTyping(first.current!) }, [expense])
  const before = expense?.expense_shares ?? []
  // People already on the expense stay listed even if they have left the trip.
  const people = [...new Set([...members.map((m) => m.user_id), ...before.map((s) => s.user_id)])].filter((p): p is string => Boolean(p))
  const take = (of: (s: Expense['expense_shares'][number]) => number | null) =>
    Object.fromEntries(before.flatMap((s) => (s.user_id && Number(of(s)) > 0 ? [[s.user_id, Number(of(s))] as const] : [])))

  const lastRate = (c: string) => [...rows].reverse().find((e) => e.currency === c)?.home_rate
  const [currency, setCurrency] = useState(expense?.currency ?? rows.at(-1)?.currency ?? home)
  const [rate, setRate] = useState(String(expense?.home_rate ?? lastRate(currency) ?? ''))
  const [amount, setAmount] = useState(String(expense?.amount ?? ''))
  const currencies = [...new Set([currency, home, ...rows.map((e) => e.currency), ...COMMON])]

  const events = items.filter((i) => i.id === expense?.item_id || (i.kind !== 'note' && i.title && (i.day || !i.option_group_id)))
    .sort((a, b) => (a.day ?? '~').localeCompare(b.day ?? '~') || (a.start_time ?? '~').localeCompare(b.start_time ?? '~'))
  const [item, setItem] = useState(expense ? events.find((i) => i.id === expense.item_id)?.id ?? OTHER : events.length ? '' : OTHER)
  const [title, setTitle] = useState(expense?.title ?? '')
  const event = events.find((i) => i.id === item)
  // An event names its cost. Costs named by hand keep their own name.
  const ownName = item === OTHER || (event?.id === expense?.item_id && event && event.title !== expense?.title)

  const payers = take((s) => s.paid)
  const [payer, setPayer] = useState(expense && !expense.charged ? NOBODY : Object.keys(payers).length > 1 ? SEVERAL : Object.keys(payers)[0] ?? userId)
  const [paid, setPaid] = useState<Typed>(typed(payers))
  const [day, setDay] = useState(expense?.spent_on ?? today())
  const [note, setNote] = useState(expense?.note ?? '')

  const sharing = before.flatMap((s) => (s.user_id && (Number(s.amount) > 0 || s.weight) ? [s.user_id] : []))
  const [way, setWay] = useState<Way>(!expense ? 'equal' : expense.split_by === 'equal' && !members.every((m) => sharing.includes(m.user_id)) ? 'some' : expense.split_by)
  const [included, setIncluded] = useState<string[]>(expense ? sharing : members.map((m) => m.user_id))
  const [parts, setParts] = useState<Typed>(way === 'amount' ? typed(take((s) => s.amount)) : Object.fromEntries(Object.entries(take((s) => s.weight)).map(([p, n]) => [p, String(n)])))

  const sum = Number(amount) || 0
  // Until it's paid, keep whoever was going to pay.
  const paidBy = payer === SEVERAL ? numbers(paid) : payer !== NOBODY ? { [payer]: sum } : Object.keys(payers).length ? splitBy(sum, payers) : { [userId]: sum }
  const even = way === 'equal' || way === 'some'
  const weights = even ? Object.fromEntries(included.map((p) => [p, 1])) : numbers(parts)
  const shares = way === 'none' ? paidBy : way === 'amount' ? weights : splitBy(sum, weights)
  const show = (n: number) => money(n, currency)

  function changeCurrency(c: string) {
    setCurrency(c)
    setRate(String(lastRate(c) ?? ''))
  }
  function changeItem(value: string) {
    setItem(value)
    setTitle(events.find((i) => i.id === value)?.title ?? '')
  }
  function changePayer(value: string) {
    setPayer(value)
    if (value === SEVERAL) setPaid(typed(splitEvenly(sum, members.map((m) => m.user_id))))
  }
  // A new way starts from an even split between the people already chosen.
  function changeWay(value: Way) {
    const who = value !== 'equal' && Object.keys(shares).length ? Object.keys(shares) : members.map((m) => m.user_id)
    setWay(value)
    setIncluded(who)
    if (value === 'percent') setParts(typed(splitEvenly(100, who)))
    if (value === 'shares') setParts(Object.fromEntries(who.map((p) => [p, '1'])))
    if (value === 'amount') setParts(typed(splitEvenly(sum, who)))
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!item) return setError('Choose what this is for.')
    const wrongSplit = (message: string) => { setMore(true); setError(message) }
    if (total(paidBy) !== cents(sum)) return setError(`What people paid adds up to ${show(total(paidBy) / 100)}, not ${show(sum)}.`)
    if (!total(weights) && way !== 'none') return wrongSplit('Choose who shares this.')
    if (way === 'percent' && total(weights) !== 10_000) return wrongSplit(`The percentages add up to ${total(weights) / 100}, not 100.`)
    if (total(shares) !== cents(sum)) return wrongSplit(`The shares add up to ${show(total(shares) / 100)}, not ${show(sum)}.`)
    const moved = event && event.id !== expense?.item_id
    if (await save(() => supabase.rpc('save_expense', {
      p_trip: trip.id, p_id: expense?.id ?? null, p_title: title.trim(), p_category: expense && !moved ? expense.category : event ? typeOf(event.kind) : 'other',
      p_amount: sum, p_currency: currency, p_home_rate: currency === home ? 1 : Number(rate), p_spent_on: day,
      p_paid_by: Object.entries(paidBy).sort(([, a], [, b]) => b - a)[0]![0], p_item: event?.id ?? null, p_shares: shares, p_paid: paidBy,
      p_split_by: way === 'some' ? 'equal' : way, p_weights: way === 'amount' || way === 'none' ? null : weights, p_charged: payer !== NOBODY, p_note: note,
    }))) onSaved()
  }
  async function remove() {
    if (await save(() => supabase.from('expenses').delete().eq('id', expense!.id), "Couldn't delete it. Try again.")) onSaved()
  }
  const number = (p: string, values: Typed, set: (v: Typed) => void, unit: string) => (
    <input type="number" inputMode="decimal" min="0" max="999999999" step="0.01" aria-label={`${nameOf(view, p)}, ${unit}`} value={values[p] ?? ''} onChange={(e) => set({ ...values, [p]: e.target.value })} />
  )

  return (
    <Sheet title={expense ? 'Edit cost' : 'Add cost'} onClose={onClose}>
      <form className="costform" onSubmit={(e) => void submit(e)}>
        <fieldset disabled={busy}>
          <div className="bigamount">
            <SelectPill label="Currency" value={currency} options={currencies.map((c) => [c, c])} onChange={changeCurrency} />
            <input ref={first} aria-label="Amount" type="number" inputMode="decimal" required min="0.01" max="999999999" step="0.01"
              placeholder="0.00" style={{ width: `${Math.max(4, amount.length) + .25}ch` }} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <Pick label="For" value={item} onChange={changeItem} options={[...events.map((i) => [i.id, i.day ? `${i.title}, ${dayAndDate(i.day)}` : i.title, i.title] as const), [OTHER, 'Something else']]} />
          {ownName && <input className="wide" aria-label="Name" required maxLength={200} pattern=".*\S.*" title="A name" placeholder="What is it?" value={title} onChange={(e) => setTitle(e.target.value)} />}
          <Pick label="Paid by" value={payer} onChange={changePayer} options={[...people.map((p) => [p, nameOf(view, p)] as const), ...(people.length > 1 ? [[SEVERAL, 'Several people'] as const] : []), [NOBODY, 'Not paid yet']]} />
          {payer === SEVERAL && <ul className="askmore">{people.map((p) => <li key={p}><span className="name">{nameOf(view, p)}</span>{number(p, paid, setPaid, 'paid')}</li>)}</ul>}

          {more && <Pick label="Split" value={way} options={WAYS} onChange={(w) => changeWay(w as Way)} />}
          {more && way !== 'none' && way !== 'equal' && <ul className="askmore">{people.map((p) => <li key={p}>{even
            ? <label><input type="checkbox" checked={included.includes(p)}
              onChange={(e) => setIncluded(e.target.checked ? people.filter((x) => x === p || included.includes(x)) : included.filter((x) => x !== p))} />
              <span className="name">{nameOf(view, p)}</span>{included.includes(p) && sum > 0 && <span className="when">{show(shares[p] ?? 0)}</span>}</label>
            : <><span className="name">{nameOf(view, p)}{way !== 'amount' && sum > 0 && <small>{show(shares[p] ?? 0)}</small>}</span>
              {number(p, parts, setParts, way === 'percent' ? 'percent' : way === 'shares' ? 'shares' : 'amount')}</>}</li>)}</ul>}
          {more && <PickDate label={payer === NOBODY ? 'Due' : 'Paid on'} value={day} required onChange={(d) => { if (d) setDay(d) }} />}
          {currency !== home && (more || !lastRate(currency)) && <Ask label={`1 ${currency} in ${home}`}>
            <TextPill label={`1 ${currency} in ${home}`} type="number" inputMode="decimal" required min="0.000001" max="9999999" step="any" placeholder="0.00" value={rate} onChange={(e) => setRate(e.target.value)} /></Ask>}
          {more && <textarea className="wide" aria-label="Note" rows={1} maxLength={1000} placeholder="Add a note" value={note} onChange={(e) => setNote(e.target.value)} />}
        </fieldset>
        {expense?.settled && <p className="hint">Settled, so this won't change who owes whom.</p>}
        {error && <p role="alert" className="error">{error}</p>}
        <Actions>
          <button className="primary" disabled={busy}>{busy ? 'Saving…' : expense ? 'Save' : 'Add cost'}</button>
          {!more && <button type="button" onClick={() => setMore(true)}>More</button>}
          {expense && <Delete disabled={busy} onDelete={() => void remove()} />}
        </Actions>
      </form>
    </Sheet>
  )
}
