-- A note on a cost. Notes about money live here, not on the event.
alter table public.expenses add column note text check (char_length(note) <= 1000);

-- The same function with one more optional detail. Leaving p_note out keeps the saved note,
-- so an app still open on the old version can't erase it. An empty one removes it.
drop function public.save_expense(uuid, uuid, text, text, numeric, text, numeric, date, uuid, uuid, jsonb, jsonb, text, jsonb, boolean);
create function public.save_expense(
  p_trip uuid, p_id uuid, p_title text, p_category text, p_amount numeric, p_currency text,
  p_home_rate numeric, p_spent_on date, p_paid_by uuid, p_item uuid, p_shares jsonb,
  p_paid jsonb default null, p_split_by text default 'amount', p_weights jsonb default null,
  p_charged boolean default null, p_note text default null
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
      spent_on, paid_by, created_by, split_by, charged, note)
    values (p_trip, p_item, trim(p_title), p_category, p_amount, p_currency, p_home_rate,
      p_spent_on, p_paid_by, auth.uid(), p_split_by, coalesce(p_charged, true),
      nullif(trim(p_note), ''))
    returning id into v_id;
  else
    update public.expenses set item_id = p_item, title = trim(p_title), category = p_category,
      amount = p_amount, currency = p_currency, home_rate = p_home_rate, spent_on = p_spent_on,
      paid_by = p_paid_by, split_by = p_split_by, charged = coalesce(p_charged, charged),
      settled = settled and coalesce(p_charged, charged),
      note = case when p_note is null then note else nullif(trim(p_note), '') end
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

revoke execute on function public.save_expense(uuid, uuid, text, text, numeric, text, numeric, date, uuid, uuid, jsonb, jsonb, text, jsonb, boolean, text)
  from public, anon, authenticated;
grant execute on function public.save_expense(uuid, uuid, text, text, numeric, text, numeric, date, uuid, uuid, jsonb, jsonb, text, jsonb, boolean, text)
  to authenticated;
