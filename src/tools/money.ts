// Split-cost arithmetic, in whole cents so nothing is lost to rounding.
export type Share = { user_id: string | null; amount: number }
export type Expense = {
  id: string; item_id: string | null; title: string; category: string; amount: number; currency: string
  home_rate: number; spent_on: string; paid_by: string | null; expense_shares: Share[]
}

const cents = (n: number) => Math.round(Number(n) * 100)
export const inHome = (e: Pick<Expense, 'amount' | 'home_rate'>) => cents(Number(e.amount) * Number(e.home_rate)) / 100

// Leftover cents go to the first people, one each.
export function splitEvenly(amount: number, people: string[]): Record<string, number> {
  const total = cents(amount)
  const each = Math.floor(total / people.length)
  const extra = total - each * people.length
  return Object.fromEntries(people.map((p, i) => [p, (each + (i < extra ? 1 : 0)) / 100]))
}

// What each person is owed (positive) or owes (negative), in the home currency.
// The payer is credited with exactly what the shares add up to, so it always sums to zero.
export function balances(expenses: Expense[]) {
  const owed = new Map<string, number>()
  const add = (who: string | null, n: number) => owed.set(who ?? '', (owed.get(who ?? '') ?? 0) + n)
  for (const e of expenses) {
    for (const s of e.expense_shares) {
      const share = cents(Number(s.amount) * Number(e.home_rate))
      add(s.user_id, -share)
      add(e.paid_by, share)
    }
  }
  return owed
}

// Who should pay whom so everyone is even.
export function settle(expenses: Expense[]) {
  const people = [...balances(expenses)].filter(([, n]) => n !== 0)
  const debtors = people.filter(([, n]) => n < 0).map(([who, n]) => ({ who, left: -n })).sort((a, b) => b.left - a.left)
  const creditors = people.filter(([, n]) => n > 0).map(([who, n]) => ({ who, left: n })).sort((a, b) => b.left - a.left)
  const payments: { from: string; to: string; amount: number }[] = []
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
