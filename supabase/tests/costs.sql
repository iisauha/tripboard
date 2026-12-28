-- Break-in tests for several payers, uneven splits, ticks and paying back. Runs after schedule.sql.
\set ON_ERROR_STOP on
reset role;
delete from public.trips;
delete from t.v where k not in ('owner', 'editor', 'viewer', 'outsider');
create function t.cost(p_id uuid, p_amount numeric, p_payer uuid, p_shares jsonb, p_paid jsonb default null,
  p_split text default 'amount', p_weights jsonb default null, p_charged boolean default null, p_trip uuid default t.id('trip')) returns uuid language sql as $$
  select public.save_expense(p_trip, p_id, 'Hotel', 'lodging', p_amount, 'USD', 1, '2030-06-02', p_payer, null, p_shares, p_paid, p_split, p_weights, p_charged) $$;
-- What an app would send as "the open costs I can see".
create function t.seen() returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(id, updated_at), '{}') from public.expenses where trip_id = t.id('trip') and charged and not settled $$;
create function t.pay(p_amount numeric, p_close boolean, p_seen jsonb default t.seen(), p_trip uuid default t.id('trip')) returns uuid language sql as $$
  select public.record_payment(p_trip, t.id('editor'), t.id('owner'), p_amount, '2030-06-03', p_seen, p_close) $$;

set role authenticated;
select t.login('owner');
insert into t.v (k, id) values ('trip', public.create_trip('Test trip', '2030-06-01', '2030-06-09'));
reset role;
insert into public.trip_members select t.id('trip'), t.id(r), r::public.trip_role from unnest(array['editor', 'viewer']) r;
set role authenticated;
select t.login('outsider');
insert into t.v (k, id) values ('trip2', public.create_trip('Mine', '2030-06-01', '2030-06-09'));

-- saving
select t.login('editor');
insert into t.v (k, id) values ('old', public.save_expense(t.id('trip'), null, 'Dinner', 'food', 20, 'USD', 1, '2030-06-02', t.id('owner'), null, jsonb_build_object(t.id('editor'), 20)));
select t.ok((select charged and not settled and split_by = 'amount' from public.expenses where id = t.id('old')), 'the older app can still save a cost');
select t.ok((select paid = 20 and amount = 0 from public.expense_shares where user_id = t.id('owner')), 'and its payer is recorded');
insert into t.v (k, id) values ('both', t.cost(null, 100, t.id('owner'), jsonb_build_object(t.id('owner'), 70, t.id('editor'), 30), jsonb_build_object(t.id('owner'), 60, t.id('editor'), 40), 'percent', jsonb_build_object(t.id('owner'), 70, t.id('editor'), 30), false));
select t.ok((select sum(paid) = 100 and sum(amount) = 100 and sum(weight) = 100 from public.expense_shares where expense_id = t.id('both')), 'two people can pay for one cost, split by percent');
select t.denied(format('select t.cost(null,100,%L,%L,%L)', t.id('owner'), jsonb_build_object(t.id('owner'), 100), jsonb_build_object(t.id('owner'), 60)), 'payments must add up');
select t.denied(format('select t.cost(null,100,%L,%L,%L)', t.id('owner'), jsonb_build_object(t.id('owner'), 100), jsonb_build_object(t.id('owner'), 110, t.id('editor'), -10)), 'no negative payments');
select t.denied(format('select t.cost(null,100,%L,%L,%L)', t.id('owner'), jsonb_build_object(t.id('owner'), 100), jsonb_build_object(t.id('owner'), 60, t.id('outsider'), 40)), 'every payer must be on the trip');
select t.denied(format('select t.cost(null,100,%L,%L,%L)', t.id('owner'), jsonb_build_object(t.id('owner'), 100), jsonb_build_object(t.id('editor'), 100)), 'the main payer must have paid something');
select t.denied(format('select t.cost(null,100,%L,%L,null,''dice'')', t.id('owner'), jsonb_build_object(t.id('owner'), 100)), 'unknown ways to split are refused');
select t.denied(format('select t.cost(null,100,%L,%L,null,''shares'',%L)', t.id('owner'), jsonb_build_object(t.id('owner'), 100), jsonb_build_object(t.id('owner'), x)), 'a weight cannot be ' || x) from unnest(array['0', '-1', 'NaN']) x;
select t.denied(format('select t.cost(null,''NaN'',%L,%L)', t.id('owner'), jsonb_build_object(t.id('owner'), 'NaN')), 'an amount must be a number');
select t.denied('update public.' || x, 'cannot change directly: ' || x) from unnest(array['expense_shares set paid = 1', 'expenses set settled_with = null', 'expenses set amount = 1']) x;

-- notes
insert into t.v (k, id) values ('noted', public.save_expense(t.id('trip'), null, 'Taxi', 'transport', 20, 'USD', 1, '2030-06-02', t.id('owner'), null, jsonb_build_object(t.id('owner'), 20), p_note => ' Cash only '));
select t.ok((select note = 'Cash only' from public.expenses where id = t.id('noted')), 'a cost can have a note');
select t.cost(t.id('noted'), 21, t.id('owner'), jsonb_build_object(t.id('owner'), 21));
select t.ok((select note = 'Cash only' and amount = 21 from public.expenses where id = t.id('noted')), 'the older app keeps the note when it edits a cost');
select public.save_expense(t.id('trip'), t.id('noted'), 'Taxi', 'transport', 20, 'USD', 1, '2030-06-02', t.id('owner'), null, jsonb_build_object(t.id('owner'), 20), p_note => '');
select t.ok((select note is null from public.expenses where id = t.id('noted')), 'an empty note removes it');
select t.denied('update public.expenses set note = ''x''', 'a note is only changed through save_expense');
delete from public.expenses where id = t.id('noted');

-- ticks
select t.denied(format('update public.expenses set settled = true where id = %L', t.id('both')), 'a cost that is not charged cannot be settled');
select t.touches(format('update public.expenses set charged = true, settled = true where id = %L', t.id('both')), 1, 'an editor can tick charged and settled');
select t.cost(t.id('both'), 100, t.id('owner'), jsonb_build_object(t.id('editor'), 100));
select t.ok((select charged and settled from public.expenses where id = t.id('both')), 'editing keeps the ticks');
select t.cost(t.id('both'), 100, t.id('owner'), jsonb_build_object(t.id('editor'), 100), p_charged => false);
select t.ok((select not charged and not settled from public.expenses where id = t.id('both')), 'taking back charged also takes back settled');
update public.expenses set charged = true;

-- paying back
insert into t.v (k, txt) values ('seen', t.seen()::text);
insert into t.v (k, id) values ('part', t.pay(50, false));
select t.ok((select count(*) = 3 from public.expenses where not settled), 'part of a debt settles nothing yet');
select t.denied(format('select t.pay(50,false,%L)', txt), 'the same payment cannot be recorded twice') from t.v where k = 'seen';
select t.denied('select t.pay(-5,false)', 'no negative paybacks');
select t.denied(format('select public.record_payment(%L,%L,%L,5,''2030-06-03'',t.seen(),true)', t.id('trip'), t.id('editor'), t.id('outsider')), 'cannot pay an outsider');
insert into t.v (k, id) values ('last', t.pay(70, true));
select t.ok((select bool_and(settled) and count(*) = 4 from public.expenses), 'the last payment settles everything');
select t.touches(format('update public.expenses set settled = false where id = %L', t.id('old')), 1, 'one cost can be opened again');
select t.touches(format('update public.expenses set settled = true where id = %L', t.id('old')), 1, 'and settled by hand');
select t.touches(format('delete from public.expenses where id = %L', t.id('last')), 1, 'a payment can be deleted');
select t.ok((select array_agg(id) = array[t.id('old')] from public.expenses where settled), 'which opens only the costs it had settled');

select t.login('viewer');
select t.touches('update public.expenses set settled = true', 0, 'viewer cannot tick');
select t.denied('select t.pay(5,true)', 'viewer cannot record a payment');
select t.login('outsider');
select t.touches('update public.expenses set settled = true', 0, 'outsider cannot tick');
select t.touches('select * from public.expense_shares', 0, 'outsider sees no payers');
select t.denied('select t.pay(5,true)', 'outsider cannot record a payment');
select t.denied(format('select t.pay(5,true,%L,%L)', '{}', t.id('trip2')), 'nor name another trip''s people on my own');
set role anon;
select set_config('request.jwt.claims', '', false);
select t.denied('select public.record_payment(null,null,null,null,null,null,null)', 'signed out: cannot record a payment');
select t.denied('update public.expenses set settled = true', 'signed out: cannot tick');

set role authenticated;
select t.login('editor');
select t.touches('delete from public.trip_members where user_id = auth.uid()', 1, 'a payer can leave');
select t.login('owner');
select t.ok(t.cost(t.id('both'), 90, t.id('owner'), jsonb_build_object(t.id('editor'), 90), jsonb_build_object(t.id('owner'), 80, t.id('editor'), 10)) = t.id('both'), 'their costs can still be corrected');
select t.touches(format('delete from public.trips where id = %L', t.id('trip')), 1, 'a trip with settled costs can be deleted');
reset role;
select t.ok(not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity), 'every table still has row-level security');
select 'PASSED ' || last_value || ' checks' as result from t.passed;
