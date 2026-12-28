-- A fork in the road: switching between two plans, what must survive it, and break-in tests.
\set ON_ERROR_STOP on
reset role;
delete from public.trips;
delete from t.v where k not in ('owner', 'editor', 'viewer', 'outsider');
insert into t.v (k, id) select x, gen_random_uuid() from unnest(array['tower', 'lunch', 'dinner', 'museum', 'cafe', 'old', 'flight', 'ride', 'rides', 'spare', 'other', 'late']) x;
set role authenticated;
select t.login('owner');
insert into t.v (k, id) values ('trip', public.create_trip('Test trip', '2030-06-01', '2030-06-09'));
reset role;
insert into public.trip_members select t.id('trip'), t.id(r), r::public.trip_role from unnest(array['editor', 'viewer']) r;
create function t.on_day() returns text language sql as $$
  select string_agg(title, ', ' order by start_time) from public.items where trip_id = t.id('trip') and day = '2030-06-02' and plan = 'A' $$;
set role authenticated;
select t.login('outsider');
insert into t.v (k, id) values ('trip2', public.create_trip('Mine', '2030-06-01', '2030-06-09'));
insert into public.items (id, trip_id, title, day) values (t.id('other'), t.id('trip2'), 'Other', '2030-06-02');

select t.login('editor');
insert into public.items (id, trip_id, title, kind, status, day, start_time, reserved_time) values
  (t.id('tower'), t.id('trip'), 'Tower', 'activity', 'booked', '2030-06-02', '10:30', '10:30'), (t.id('lunch'), t.id('trip'), 'Lunch', 'food', 'idea', '2030-06-02', '13:00', null),
  (t.id('dinner'), t.id('trip'), 'Dinner', 'food', 'idea', '2030-06-02', '20:00', null), (t.id('late'), t.id('trip'), 'Late', 'food', 'idea', '2030-06-03', '20:00', null);
insert into public.items (id, trip_id, title, plan, day, start_time) values (t.id('old'), t.id('trip'), 'Old spare', 'B', '2030-06-02', '15:00');

select t.denied(format('select public.start_fork(%L, ''2030-06-02'', ''{}'', null)', t.id('trip')), 'a fork needs a place in the day');
select t.denied(format('select public.start_fork(%L, ''2030-06-02'', array[%L, %L]::uuid[], null)', t.id('trip'), t.id('tower'), t.id('late')), 'and events from that day only');
select t.denied(format('select public.start_fork(%L, ''2030-06-02'', array[%L]::uuid[], null)', t.id('trip'), t.id('other')), 'and not from another trip');
insert into t.v (k, id) values ('fork', public.start_fork(t.id('trip'), '2030-06-02', array[t.id('tower'), t.id('lunch')], ' If it rains '));
select t.ok((select plan = 'A' and reason = 'If it rains' and position = 630 from public.forks where id = t.id('fork')), 'it starts on plan A, where the first event is');
select t.ok(t.on_day() = 'Tower, Lunch, Dinner', 'starting one leaves the day as it was');
select t.ok((select fork_id = t.id('fork') and fork_branch = 'B' and plan = 'B' from public.items where id = t.id('old')), 'a Plan B saved before joins it');
select t.denied(format('select public.start_fork(%L, ''2030-06-02'', array[%L]::uuid[], null)', t.id('trip'), t.id('lunch')), 'an event is in one fork at most');

insert into public.items (id, trip_id, title, start_time, fork_id, fork_branch) values
  (t.id('museum'), t.id('trip'), 'Museum', '11:00', t.id('fork'), 'B'), (t.id('cafe'), t.id('trip'), 'Cafe', '14:00', t.id('fork'), 'B');
select t.ok((select plan = 'B' and day = '2030-06-02' from public.items where id = t.id('museum')), 'an event added to plan B waits on that day');
update public.items set plan = 'A' where id = t.id('museum');
select t.ok((select plan = 'B' from public.items where id = t.id('museum')), 'an old screen cannot put a waiting event on the day by itself');

select t.touches(format('update public.forks set plan = ''B'' where id = %L', t.id('fork')), 1, 'editor switches');
select t.ok(t.on_day() = 'Museum, Cafe, Old spare, Dinner', 'the whole plan changes, and what comes after stays');
select t.ok((select day = '2030-06-02' and plan = 'B' and start_time = '10:30' and reserved_time = '10:30' and status = 'booked' from public.items where id = t.id('tower')), 'the first plan waits with its times and reservation');
insert into public.items (trip_id, title, start_time, fork_id, fork_branch, plan) values (t.id('trip'), 'Park', '16:00', t.id('fork'), 'A', 'A');
select t.ok((select plan = 'B' from public.items where title = 'Park'), 'one added to the plan that is off waits too');
delete from public.items where title = 'Park';

-- a backup inside a plan
insert into public.items (id, trip_id, title, kind, option_group_id) values (t.id('spare'), t.id('trip'), 'Spare', 'activity', public.backup_group(t.id('museum')));
select public.swap_backup(t.id('spare'));
select t.ok((select fork_id = t.id('fork') and fork_branch = 'B' and plan = 'A' from public.items where id = t.id('spare'))
  and (select fork_id is null and day is null from public.items where id = t.id('museum')), 'a backup takes the event''s place in its plan');
update public.forks set plan = 'A' where id = t.id('fork');
select t.ok(t.on_day() = 'Tower, Lunch, Dinner', 'switching back restores the day exactly');
select t.ok((select status = 'booked' and reserved_time = '10:30' from public.items where id = t.id('tower')), 'with the reservation');
select public.swap_backup(t.id('museum'));
select t.ok((select plan = 'B' and day = '2030-06-02' and fork_branch = 'B' from public.items where id = t.id('museum')) and t.on_day() = 'Tower, Lunch, Dinner', 'swapping inside the plan that is off keeps it off');

-- leaving a plan
update public.items set day = '2030-06-04' where id = t.id('cafe');
select t.ok((select plan = 'A' and day = '2030-06-04' and fork_id is null and fork_branch is null from public.items where id = t.id('cafe')), 'moved to another day, an event leaves the fork and counts there');
insert into public.items (id, trip_id, title, kind, day) values (t.id('flight'), t.id('trip'), 'Fly', 'flight', '2030-06-02');
insert into public.option_groups (id, trip_id, title, flight_item_id, leg) values (t.id('rides'), t.id('trip'), 'Rides', t.id('flight'), 'to_airport');
insert into public.items (id, trip_id, title, kind, option_group_id) values (t.id('ride'), t.id('trip'), 'Taxi', 'transport', t.id('rides'));
select t.denied(format('update public.items set fork_id = %L where id = %L', t.id('fork'), t.id('flight')), 'a flight belongs to no plan');
select t.denied(format('update public.items set fork_id = %L where id = %L', t.id('fork'), t.id('ride')), 'nor does an airport ride');
select t.denied(format('select public.start_fork(%L, ''2030-06-02'', array[%L]::uuid[], null)', t.id('trip'), t.id('flight')), 'nor can one start a fork');
select t.denied(format('update public.forks set reason = %L where id = %L', repeat('x', 81), t.id('fork')), 'a reason stays short');
select t.denied(format('update public.forks set day = ''2030-06-05'' where id = %L', t.id('fork')), 'a fork stays on its day');

-- everyone else
select t.login('viewer');
select t.touches('select id from public.forks', 1, 'viewer sees the fork');
select t.touches(format('update public.forks set plan = ''B'' where id = %L', t.id('fork')), 0, 'viewer cannot switch');
select t.touches(format('delete from public.forks where id = %L', t.id('fork')), 0, 'viewer cannot remove it');
select t.denied(format('select public.start_fork(%L, ''2030-06-02'', array[%L]::uuid[], null)', t.id('trip'), t.id('dinner')), 'viewer cannot start one');
select t.denied(format('insert into public.forks (trip_id, day) values (%L, ''2030-06-02'')', t.id('trip')), 'viewer cannot add one directly');
select t.login('outsider');
select t.touches('select id from public.forks', 0, 'outsider sees no forks');
select t.touches(format('update public.forks set plan = ''B'' where id = %L', t.id('fork')), 0, 'outsider cannot switch');
select t.touches(format('delete from public.forks where id = %L', t.id('fork')), 0, 'outsider cannot remove it');
select t.denied(format('select public.start_fork(%L, ''2030-06-02'', array[%L]::uuid[], null)', t.id('trip'), t.id('dinner')), 'outsider cannot start one');
select t.denied(format('select public.start_fork(%L, ''2030-06-02'', array[%L]::uuid[], null)', t.id('trip2'), t.id('dinner')), 'nor pull this trip''s events into their own');
select t.denied(format('insert into public.items (trip_id, title, fork_id) values (%L, ''x'', %L)', t.id('trip2'), t.id('fork')), 'nor add to this fork through their own trip');
select t.denied(format('update public.items set fork_id = %L where id = %L', t.id('fork'), t.id('other')), 'nor move their event into it');
select t.denied(format('insert into public.forks (trip_id, day) values (%L, ''2030-06-02'')', t.id('trip')), 'nor add one directly');
set role anon;
select set_config('request.jwt.claims', '', false);
select t.denied('select id from public.forks', 'signed out: cannot read forks');
select t.denied('update public.forks set plan = ''B''', 'signed out: cannot switch');
select t.denied('select public.start_fork(null, null, null, null)', 'signed out: cannot start one');
reset role;
select t.ok(t.on_day() like 'Tower, Lunch, Dinner%', 'and none of that changed anything');

-- removing it, with plan B on
set role authenticated;
select t.login('editor');
update public.forks set plan = 'B' where id = t.id('fork');
insert into t.v (k, txt) select 'count', count(*)::text from public.items where trip_id = t.id('trip');
select t.touches(format('delete from public.forks where id = %L', t.id('fork')), 1, 'editor removes the fork');
select t.ok((select count(*)::text from public.items where trip_id = t.id('trip')) = (select txt from t.v where k = 'count'), 'no event is deleted');
select t.ok((select day = '2030-06-02' and plan = 'A' and fork_branch is null from public.items where id = t.id('museum')), 'the plan that was on stays on the day');
select t.ok((select day is null and plan = 'A' and status = 'booked' and start_time = '10:30' from public.items where id = t.id('tower')), 'the other goes to the places without a day, booking and all');
select t.login('owner');
select public.start_fork(t.id('trip'), '2030-06-02', array[t.id('museum')], null);
select t.touches(format('delete from public.trips where id = %L', t.id('trip')), 1, 'a trip with a fork can be deleted');
reset role;
select t.ok(not exists (select 1 from public.forks), 'and takes the fork along');
select 'PASSED ' || last_value || ' checks' as result from t.passed;
