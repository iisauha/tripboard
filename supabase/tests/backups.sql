-- Backups for events: swapping, what must survive it, and break-in tests. Runs after schedule.sql.
\set ON_ERROR_STOP on
reset role;
delete from public.trips;
delete from t.v where k not in ('owner', 'editor', 'viewer', 'outsider');
insert into t.v (k, id) select x, gen_random_uuid() from unnest(array['dinner', 'tapas', 'pizza', 'hotel', 'hostel', 'flight', 'ride', 'rides', 'old', 'idea1', 'idea2', 'cost']) x;
set role authenticated;
select t.login('owner');
insert into t.v (k, id) values ('trip', public.create_trip('Test trip', '2030-06-01', '2030-06-09'));
reset role;
insert into public.trip_members select t.id('trip'), t.id(r), r::public.trip_role from unnest(array['editor', 'viewer']) r;
create function t.shape(p text) returns text language sql as $$
  select concat_ws(' ', day, start_time, end_time, reserved_time, position, travel_minutes, status, end_day) from public.items where id = t.id(p) $$;
set role authenticated;
select t.login('outsider');
insert into t.v (k, id) values ('trip2', public.create_trip('Mine', '2030-06-01', '2030-06-09'));

-- a reserved dinner with a booking, a ticket, a place, a cost and an expense
select t.login('editor');
insert into public.items (id, trip_id, title, kind, status, day, start_time, end_time, reserved_time, position, travel_mode, travel_minutes, lat, lng, cost_per_person, currency)
  values (t.id('dinner'), t.id('trip'), 'Dinner', 'food', 'booked', '2030-06-02', '18:45', '21:00', '19:00', 5, 'walk', 12, 10, 20, 40, 'EUR');
insert into public.documents (trip_id, item_id, kind, title, body, visibility) values (t.id('trip'), t.id('dinner'), 'note', 'Table', 'By the window', 'shared');
select public.save_reservation(t.id('trip'), t.id('dinner'), t.id('editor'), 'private', 'Sample', 'ABC123', null, null);
select t.ok(public.save_expense(t.id('trip'), null, 'Deposit', 'food', 10, 'EUR', 1.1, '2030-06-02', t.id('editor'), t.id('dinner'), jsonb_build_object(t.id('editor'), 10)) is not null, 'a deposit is paid');
insert into t.v (k, txt) values ('before', t.shape('dinner'));

insert into t.v (k, id) values ('group', public.backup_group(t.id('dinner')));
select t.ok(public.backup_group(t.id('dinner')) = t.id('group'), 'an event gets one group, however often it is asked for');
select t.ok(t.shape('dinner') = (select txt from t.v where k = 'before'), 'adding backups leaves the event as it was');
insert into public.items (id, trip_id, title, kind, option_group_id, backup_reason) values
  (t.id('tapas'), t.id('trip'), 'Tapas', 'food', t.id('group'), 'If it''s full'), (t.id('pizza'), t.id('trip'), 'Pizza', 'food', t.id('group'), 'If tired');
select t.denied(format('update public.items set backup_reason = %L where id = %L', repeat('x', 81), t.id('pizza')), 'a reason stays short');

select public.swap_backup(t.id('tapas'));
select t.ok((select day = '2030-06-02' and start_time = '18:45' and end_time = '21:00' and position = 5 and status = 'idea' and reserved_time is null and travel_minutes is null
  from public.items where id = t.id('tapas')), 'the backup takes the place in the day, but not the reservation or the way there');
select t.ok((select day is null and status = 'booked' and reserved_time = '19:00' and start_time = '18:45' and lat = 10 and cost_per_person = 40 from public.items where id = t.id('dinner')), 'the event waits with its reservation, map pin and cost');
select t.ok((select count(*) = 1 from public.documents where item_id = t.id('dinner')) and (select count(*) = 1 from public.expenses where item_id = t.id('dinner'))
  and (select confirmation_code = 'ABC123' and item_id = t.id('dinner') from public.trip_reservations(t.id('trip'))), 'its ticket, expense and booking code stay with it');
select t.ok((select chosen_item_id = t.id('tapas') from public.option_groups where id = t.id('group')), 'the group knows which one is on');
select public.swap_backup(t.id('tapas'));
select t.ok((select count(*) = 1 from public.items where option_group_id = t.id('group') and day is not null), 'swapping in the same one twice changes nothing');
select public.swap_backup(t.id('dinner'));
select t.ok(t.shape('dinner') = (select txt from t.v where k = 'before'), 'swapping back restores the event exactly');

-- moving the event moves its backups' place too
update public.items set day = '2030-06-04' where id = t.id('dinner');
select public.swap_backup(t.id('pizza'));
select t.ok((select day = '2030-06-04' from public.items where id = t.id('pizza')), 'a backup follows an event that moved');
update public.items set day = '2030-06-05', start_time = '20:00' where id = t.id('pizza');
delete from public.items where id = t.id('pizza');
select t.ok((select chosen_item_id is null and day = '2030-06-05' and start_time = '20:00' from public.option_groups where id = t.id('group')), 'deleting the event keeps its backups and their place');
select public.swap_backup(t.id('tapas'));
select t.ok((select day = '2030-06-05' and start_time = '18:45' from public.items where id = t.id('tapas')), 'and one can still be swapped in');

-- options saved before this existed
insert into public.option_groups (id, trip_id, title, day, start_time) values (t.id('old'), t.id('trip'), 'First night', '2030-06-01', '20:30');
insert into public.items (id, trip_id, title, option_group_id) values (t.id('idea1'), t.id('trip'), 'One', t.id('old')), (t.id('idea2'), t.id('trip'), 'Two', t.id('old'));
insert into public.option_votes (trip_id, item_id) values (t.id('trip'), t.id('idea1'));
select public.swap_backup(t.id('idea1'));
select t.ok((select day = '2030-06-01' and start_time = '20:30' from public.items where id = t.id('idea1')), 'an undecided group picks its first event the same way');
select t.ok((select count(*) = 1 from public.option_votes), 'votes are kept');

update public.option_groups set chosen_item_id = null where id = t.id('old');
select public.swap_backup(t.id('idea2'));
select t.ok((select array_agg(title) = array['Two'] from public.items where option_group_id = t.id('old') and day is not null), 'an option given a day by hand is swapped out, not doubled');
select public.swap_backup(t.id('idea1'));

-- stays, flights and rides
insert into public.items (id, trip_id, title, kind, day, end_day) values (t.id('hotel'), t.id('trip'), 'Hotel', 'lodging', '2030-06-01', '2030-06-04');
insert into public.items (id, trip_id, title, kind, option_group_id) values (t.id('hostel'), t.id('trip'), 'Hostel', 'lodging', public.backup_group(t.id('hotel')));
select public.swap_backup(t.id('hostel'));
select t.ok((select day = '2030-06-01' and end_day = '2030-06-04' from public.items where id = t.id('hostel')), 'a backup stay covers the same nights');
update public.items set option_group_id = (select option_group_id from public.items where id = t.id('hostel')) where id = t.id('dinner');
select t.denied(format('select public.swap_backup(%L)', t.id('dinner')), 'a stay cannot be swapped with something else');
insert into public.items (id, trip_id, title, kind, day) values (t.id('flight'), t.id('trip'), 'AAA to BBB', 'flight', '2030-06-01');
select t.denied(format('select public.backup_group(%L)', t.id('flight')), 'a flight has no backups');
insert into public.option_groups (id, trip_id, title, flight_item_id, leg, day, start_time) values (t.id('rides'), t.id('trip'), 'Rides', t.id('flight'), 'to_airport', '2030-06-01', '14:00');
insert into public.items (id, trip_id, title, kind, option_group_id) values (t.id('ride'), t.id('trip'), 'Taxi', 'transport', t.id('rides'));
select t.denied(format('select public.swap_backup(%L)', t.id('ride')), 'rides keep their own way of picking');
select t.denied(format('select public.backup_group(%L)', t.id('ride')), 'and have no backups');
select public.choose_option(t.id('rides'), t.id('ride'));
select t.ok((select day = '2030-06-01' from public.items where id = t.id('ride')), 'picking a ride still works');

-- everyone else
select t.login('viewer');
select t.denied(format('select public.backup_group(%L)', t.id('tapas')), 'viewer cannot add a backup');
select t.denied(format('select public.swap_backup(%L)', t.id('idea2')), 'viewer cannot swap');
select t.login('outsider');
select t.denied(format('select public.backup_group(%L)', t.id('tapas')), 'outsider cannot add a backup');
select t.denied(format('select public.swap_backup(%L)', t.id('idea2')), 'outsider cannot swap');
select t.denied(format('insert into public.items (trip_id,title,option_group_id) values (%L,''x'',%L)', t.id('trip2'), t.id('old')), 'cannot add a backup to another trip''s event through my own');
set role anon;
select set_config('request.jwt.claims', '', false);
select t.denied('select public.swap_backup(null)', 'signed out: cannot swap');
select t.denied('select public.backup_group(null)', 'signed out: cannot add a backup');
reset role;
select t.ok((select chosen_item_id = t.id('idea1') from public.option_groups where id = t.id('old')), 'and none of that changed anything');
select 'PASSED ' || last_value || ' checks' as result from t.passed;
