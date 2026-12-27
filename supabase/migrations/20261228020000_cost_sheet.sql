-- Costs that work like a shared spreadsheet: charged or still to pay, settled or not,
-- paid by one person or several, and split in any way.

alter table public.expenses
  -- Not charged yet means planned: it counts in the trip's total, but nobody owes for it.
  add column charged boolean not null default true,
  -- Paid back outside the app, or closed by the payment in settled_with.
  add column settled boolean not null default false,
  add column settled_with uuid,
  -- How the shares were worked out, so the form can open the same way again.
  -- 'none' means not split: each person bears exactly what they paid.
  add column split_by text not null default 'amount'
    check (split_by in ('equal', 'percent', 'shares', 'amount', 'none')),
  add constraint settled_means_charged check (charged or not settled);

-- One row per person on an expense: `amount` is their share, `paid` is what they put in.
-- `weight` is their percentage or number of shares. NaN sorts above every number, so the
-- upper limits also keep it out.
alter table public.expense_shares
  add column paid numeric(12, 2) not null default 0 check (paid >= 0 and paid < 1e10),
  add column weight numeric(9, 2) check (weight > 0 and weight < 1e7);

-- Existing expenses had one payer. A payer whose account is gone has no id, so never conflicts.
insert into public.expense_shares (trip_id, expense_id, user_id, amount, paid)
  select trip_id, id, paid_by, 0, amount from public.expenses
  on conflict (expense_id, user_id) do update set paid = excluded.paid;
update public.expenses e set split_by = 'equal'
  where category <> 'payment' and (select max(s.amount) - min(s.amount) <= 0.01
    from public.expense_shares s where s.expense_id = e.id and s.amount > 0);

-- Same as before, plus the new details. All of them are optional, so an app that is still
-- open on the old version keeps working. Leaving p_charged out keeps what was saved.
-- p_paid looks like p_shares and says who put in how much. Without it, p_paid_by paid it all.
drop function public.save_expense(uuid, uuid, text, text, numeric, text, numeric, date, uuid, uuid, jsonb);
create function public.save_expense(
  p_trip uuid, p_id uuid, p_title text, p_category text, p_amount numeric, p_currency text,
  p_home_rate numeric, p_spent_on date, p_paid_by uuid, p_item uuid, p_shares jsonb,
  p_paid jsonb default null, p_split_by text default 'amount', p_weights jsonb default null,
  p_charged boolean default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_paid jsonb := coalesce(p_paid, jsonb_build_object(p_paid_by, p_amount));
begin
  if not private.can_edit(p_trip) then
    raise exception 'Only an editor can change expenses' using errcode = '42501';
  end if;
  if p_shares is null or jsonb_typeof(p_shares) <> 'object' or jsonb_typeof(v_paid) <> 'object'
     or jsonb_typeof(coalesce(p_weights, '{}')) <> 'object' or p_paid_by is null
     or not v_paid ? p_paid_by::text or not (p_amount < 1e10 and p_home_rate < 1e8) then
    raise exception 'Say who paid and who shares it' using errcode = '23514';
  end if;
  -- Everyone named must be on the trip, or already on this expense from before they left.
  if exists (
    select 1 from (select k::uuid as who from jsonb_object_keys(p_shares || v_paid) k) named
    where private.role_in(p_trip, who) is null
      and not exists (select 1 from public.expense_shares s
        where s.expense_id = p_id and s.trip_id = p_trip and s.user_id = who)
  ) then
    raise exception 'Someone named is not on this trip' using errcode = '23514';
  end if;
  if (select coalesce(sum(value::numeric(12, 2)), 0) from jsonb_each_text(p_shares))
     is distinct from p_amount::numeric(12, 2) then
    raise exception 'The shares must add up to the amount' using errcode = '23514';
  end if;
  if (select coalesce(sum(value::numeric(12, 2)), 0) from jsonb_each_text(v_paid))
     is distinct from p_amount::numeric(12, 2) then
    raise exception 'What people paid must add up to the amount' using errcode = '23514';
  end if;

  if p_id is null then
    insert into public.expenses (trip_id, item_id, title, category, amount, currency, home_rate,
      spent_on, paid_by, created_by, split_by, charged)
    values (p_trip, p_item, trim(p_title), p_category, p_amount, p_currency, p_home_rate,
      p_spent_on, p_paid_by, auth.uid(), p_split_by, coalesce(p_charged, true))
    returning id into v_id;
  else
    update public.expenses set item_id = p_item, title = trim(p_title), category = p_category,
      amount = p_amount, currency = p_currency, home_rate = p_home_rate, spent_on = p_spent_on,
      paid_by = p_paid_by, split_by = p_split_by, charged = coalesce(p_charged, charged),
      settled = settled and coalesce(p_charged, charged)
    where id = p_id and trip_id = p_trip returning id into v_id;
    if v_id is null then
      raise exception 'That expense is not on this trip' using errcode = 'P0002';
    end if;
    delete from public.expense_shares where expense_id = v_id;
  end if;
  insert into public.expense_shares (trip_id, expense_id, user_id, amount, paid, weight)
    select p_trip, v_id, who::uuid, coalesce((p_shares ->> who)::numeric(12, 2), 0),
      coalesce((v_paid ->> who)::numeric(12, 2), 0), (p_weights ->> who)::numeric(9, 2)
    from jsonb_object_keys(p_shares || v_paid) who
    where coalesce((p_shares ->> who)::numeric(12, 2), 0) <> 0
      or coalesce((v_paid ->> who)::numeric(12, 2), 0) <> 0 or p_weights ? who;
  return v_id;
end $$;

-- Records that one traveler paid another back. p_seen is every open cost the person was
-- looking at, as {"<expense id>": "<updated_at>"}. If anything changed since, nothing is
-- saved, so two people can't record the same payment twice. When this payment leaves
-- everyone even, p_close marks those costs, and the payment itself, as settled.
create function public.record_payment(
  p_trip uuid, p_from uuid, p_to uuid, p_amount numeric, p_on date, p_seen jsonb, p_close boolean
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not private.can_edit(p_trip) then
    raise exception 'Only an editor can record a payment' using errcode = '42501';
  end if;
  if p_from = p_to or p_seen is null or jsonb_typeof(p_seen) <> 'object' then
    raise exception 'Say who paid whom' using errcode = '23514';
  end if;
  perform 1 from public.trips where id = p_trip for update;
  if exists (
    select 1 from (select id, updated_at from public.expenses
      where trip_id = p_trip and charged and not settled) open
    full join (select key::uuid as id, value::timestamptz as updated_at from jsonb_each_text(p_seen)) seen
      using (id)
    where open.updated_at is distinct from seen.updated_at
  ) then
    -- Not 40001: the API would keep retrying it.
    raise exception 'Someone changed the costs' using errcode = 'P0001';
  end if;
  v_id := public.save_expense(p_trip, null, 'Paid back', 'payment', p_amount,
    (select home_currency from public.trips where id = p_trip), 1, p_on, p_from, null,
    jsonb_build_object(p_to, p_amount));
  if p_close then
    update public.expenses set settled = true, settled_with = v_id
      where trip_id = p_trip and charged and not settled;
  end if;
  return v_id;
end $$;

-- Deleting a payment opens the costs it had settled again.
create function private.reopen_costs() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.expenses set settled = false, settled_with = null
    where trip_id = old.trip_id and settled_with = old.id;
  return null;
end $$;
create trigger reopen_costs after delete on public.expenses
  for each row when (old.category = 'payment') execute function private.reopen_costs();
create function private.forget_payment() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.settled_with := null;
  return new;
end $$;
create trigger forget_payment before update on public.expenses
  for each row when (old.settled and not new.settled) execute function private.forget_payment();

revoke execute on function
  public.save_expense(uuid, uuid, text, text, numeric, text, numeric, date, uuid, uuid, jsonb, jsonb, text, jsonb, boolean),
  public.record_payment(uuid, uuid, uuid, numeric, date, jsonb, boolean),
  private.reopen_costs(), private.forget_payment() from public, anon, authenticated;
grant execute on function
  public.save_expense(uuid, uuid, text, text, numeric, text, numeric, date, uuid, uuid, jsonb, jsonb, text, jsonb, boolean),
  public.record_payment(uuid, uuid, uuid, numeric, date, jsonb, boolean) to authenticated;

-- The two ticks can be changed straight from a row. Everything else goes through save_expense.
grant update (charged, settled) on public.expenses to authenticated;
create policy "editors tick" on public.expenses for update to authenticated
  using (private.can_edit(trip_id)) with check (private.can_edit(trip_id));
