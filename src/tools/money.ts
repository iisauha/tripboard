// Split-cost arithmetic, in whole cents so nothing is lost to rounding.
export type SplitBy = 'equal' | 'percent' | 'shares' | 'amount' | 'none'
// One person on an expense: `amount` is their share of it, `paid` is what they put in.
export type Share = { user_id: string | null; amount: number; paid: number; weight: number | null }
export type Expense = {
  id: string; item_id: string | null; title: string; category: string; amount: number; currency: string
  home_rate: number; spent_on: string; charged: boolean; settled: boolean; split_by: SplitBy; note?: string | null
  created_at: string; updated_at: string; expense_shares: Share[]
}
export type Debt = { from: string; to: string; amount: number }

export const cents = (n: number) => Math.round(Number(n) * 100)
const sum = (all: number[]) => all.reduce((a, b) => a + b, 0)

// Divides whole cents in proportion to the weights. Cents left over go to whoever was
// rounded down the most, first person first, so the parts always add up.
export function divide(total: number, weights: number[]): number[] {
  const parts = weights.map((w) => BigInt(cents(w)))
  const all = parts.reduce((a, b) => a + b, 0n)
  if (all <= 0n) return weights.map(() => 0)
  const exact = parts.map((p) => BigInt(total) * p)
  const result = exact.map((x) => Number(x / all))
  const order = exact.map((x, i) => ({ i, rest: x % all })).sort((a, b) => (a.rest === b.rest ? a.i - b.i : a.rest < b.rest ? 1 : -1))
  for (const { i } of order.slice(0, total - sum(result))) result[i]!++
  return result
}

// The same, for an amount and people: { a: 1, b: 2 } gives b twice as much as a.
export function splitBy(amount: number, weights: Record<string, number>): Record<string, number> {
  const people = Object.keys(weights)
  const parts = divide(cents(amount), Object.values(weights))
  return Object.fromEntries(people.map((p, i) => [p, parts[i]! / 100]))
}
export const splitEvenly = (amount: number, people: string[]) => splitBy(amount, Object.fromEntries(people.map((p) => [p, 1])))

// A person's share in the trip's home currency. Totals add these up, so they always agree.
const homeCents = (e: Expense) => e.expense_shares.map((s) => cents(Number(s.amount) * Number(e.home_rate)))
export const inHome = (e: Expense) => sum(homeCents(e)) / 100

// Only what is charged and not yet settled counts toward who owes whom.
export const isOpen = (e: Expense) => e.charged && !e.settled
export const isPayment = (e: Expense) => e.category === 'payment'

// What each person is owed (positive) or owes (negative), in cents of the home currency.
export function balances(expenses: Expense[]) {
  const owed = new Map<string, number>()
  const add = (who: string | null, n: number) => owed.set(who ?? '', (owed.get(who ?? '') ?? 0) + n)
  for (const e of expenses.filter(isOpen)) {
    const shares = homeCents(e)
    const paid = divide(sum(shares), e.expense_shares.map((s) => Number(s.paid)))
    e.expense_shares.forEach((s, i) => add(s.user_id, paid[i]! - shares[i]!))
  }
  return owed
}

// Who should pay whom so everyone is even.
export function settle(expenses: Expense[]): Debt[] {
  const people = [...balances(expenses)].filter(([, n]) => n !== 0)
  const debtors = people.filter(([, n]) => n < 0).map(([who, n]) => ({ who, left: -n })).sort((a, b) => b.left - a.left)
  const creditors = people.filter(([, n]) => n > 0).map(([who, n]) => ({ who, left: n })).sort((a, b) => b.left - a.left)
  const payments: Debt[] = []
  while (debtors[0] && creditors[0]) {
    const amount = Math.min(debtors[0].left, creditors[0].left)
    payments.push({ from: debtors[0].who, to: creditors[0].who, amount: amount / 100 })
    debtors[0].left -= amount
    creditors[0].left -= amount
    if (!debtors[0].left) debtors.shift()
    if (!creditors[0].left) creditors.shift()
  }
  return payments
}

// What each person's trip has cost them so far: their own share of everything charged,
// whoever paid for it and whether or not it is settled. Each cost counts once.
export function spentEach(expenses: Expense[]) {
  const spent = new Map<string, number>()
  for (const e of expenses) {
    if (!e.charged || isPayment(e)) continue
    homeCents(e).forEach((n, i) => { const who = e.expense_shares[i]!.user_id ?? ''; spent.set(who, (spent.get(who) ?? 0) + n) })
  }
  return new Map([...spent].filter(([, n]) => n).map(([who, n]) => [who, n / 100]))
}
