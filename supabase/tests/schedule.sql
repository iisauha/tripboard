-- Break-in tests for airport rides, check-out dates and dismissed reminders. Runs after journal.sql.
\set ON_ERROR_STOP on
reset role;
delete from public.trips;
delete from t.v where k not in ('owner', 'editor', 'viewer', 'outsider');
set role authenticated;
select t.login('owner');
insert into t.v (k, id) values ('trip', public.create_trip('Test trip', '2030-06-01', '2030-06-09'));
reset role;
insert into public.trip_members select t.id('trip'), t.id(r), r::public.trip_role from unnest(array['editor', 'viewer']) r;
set role authenticated;
select t.login('outsider');
insert into t.v (k, id) values ('trip2', public.create_trip('Mine', '2030-06-01', '2030-06-09'));

-- rides
select t.login('editor');
insert into t.v (k, id) select x, gen_random_uuid() from unnest(array['flight', 'group', 'taxi', 'train', 'dinner']) x;
insert into public.items (id, trip_id, title, kind, day) values (t.id('flight'), t.id('trip'), 'AAA to BBB', 'flight', '2030-06-01');
insert into public.items (id, trip_id, title) values (t.id('dinner'), t.id('trip'), 'Dinner');
insert into public.option_groups (id, trip_id, title, flight_item_id, leg, buffer_minutes, day, start_time)
  values (t.id('group'), t.id('trip'), 'Getting to AAA', t.id('flight'), 'to_airport', 120, '2030-06-01', '14:00');
insert into public.items (id, trip_id, title, kind, option_group_id, travel_mode, travel_minutes)
  values (t.id('taxi'), t.id('trip'), 'Taxi', 'transport', t.id('group'), 'taxi', 40), (t.id('train'), t.id('trip'), 'Shuttle', 'transport', t.id('group'), 'shuttle', 55);
select public.choose_option(t.id('group'), t.id('taxi'));
select t.ok((select day = '2030-06-01' and start_time = '14:00' from public.items where id = t.id('taxi')), 'the picked ride lands on the schedule');
select t.denied(format('insert into public.option_groups (trip_id,title,flight_item_id,leg) values (%L,''x'',%L,''to_airport'')', t.id('trip'), t.id('flight')), 'one set of rides per end of a flight');
select t.denied(format('insert into public.option_groups (trip_id,title,flight_item_id) values (%L,''x'',%L)', t.id('trip'), t.id('flight')), 'rides must say which end');
select t.denied(format('insert into public.items (trip_id,title,travel_mode) values (%L,''x'',''rocket'')', t.id('trip')), 'unknown ways to travel are refused');
select t.denied(format('insert into public.items (trip_id,title,kind,day,end_day) values (%L,''x'',''lodging'',''2030-06-03'',''2030-06-02'')', t.id('trip')), 'check-out cannot come before check-in');
select t.denied(format('insert into public.items (trip_id,title,kind,bags_time) values (%L,''x'',''food'',''10:00'')', t.id('trip')), 'only a stay has a time to drop bags');
insert into t.v (k, id) values ('bagstay', gen_random_uuid());
insert into public.items (id, trip_id, title, kind, day, bags_time) values (t.id('bagstay'), t.id('trip'), 'Flat', 'lodging', '2030-06-01', '10:00');
select t.denied(format('update public.items set place_name = '''' where id = %L', t.id('bagstay')), 'a place name is never blank');
select t.touches(format('update public.items set title = ''Our flat'', place_name = ''Flat'' where id = %L', t.id('bagstay')), 1, 'editor can rename a stay and keep the name of the place');
select t.login('viewer');
select t.touches(format('update public.items set place_name = ''x'' where id = %L', t.id('bagstay')), 0, 'viewer cannot change the name of a place');
select t.touches(format('update public.items set bags_time = ''11:00'' where id = %L', t.id('bagstay')), 0, 'viewer cannot change when bags are dropped');
select t.login('outsider');
select t.touches('select place_name from public.items', 0, 'outsider cannot see the name of a place');
select t.touches('select bags_time from public.items', 0, 'outsider cannot see when bags are dropped');
select t.login('editor');
select t.touches(format('delete from public.items where id = %L', t.id('bagstay')), 1, 'editor can delete that stay');
select t.touches(format('update public.option_groups set place_title = ''Museum'', place_lat = 1, place_lng = 2 where id = %L', t.id('group')), 1, 'editor picks where a ride ends');
select t.denied(format('update public.option_groups set place_title = ''Museum'', place_address = null, place_lat = null, place_lng = null where id = %L', t.id('group')), 'a ride cannot end somewhere a map cannot find');
select t.denied(format('insert into public.option_groups (trip_id,title,place_title,place_address) values (%L,''x'',''Museum'',''Street 1'')', t.id('trip')), 'only rides have a place');
select t.login('viewer');
select t.touches(format('update public.option_groups set place_title = ''Mine'' where id = %L', t.id('group')), 0, 'viewer cannot move a ride');
select t.denied(format('insert into public.option_groups (trip_id,title,flight_item_id,leg) values (%L,''x'',%L,''from_airport'')', t.id('trip'), t.id('flight')), 'viewer cannot add rides');
select t.login('outsider');
select t.touches('select place_title from public.option_groups', 0, 'outsider cannot see where a ride ends');
select t.denied(format('insert into public.option_groups (trip_id,title,flight_item_id,leg) values (%L,''x'',%L,''from_airport'')', t.id('trip'), t.id('flight')), 'outsider cannot add rides');
select t.denied(format('insert into public.option_groups (trip_id,title,flight_item_id,leg) values (%L,''x'',%L,''from_airport'')', t.id('trip2'), t.id('flight')), 'cannot tie rides to another trip''s flight through my own');

-- crossing off
select t.login('editor');
select t.touches(format('update public.items set crossed = array[''event'', ''bags''] where id = %L', t.id('dinner')), 1, 'editor crosses off what is done');
select t.denied(format('update public.items set crossed = array[''anything''] where id = %L', t.id('dinner')), 'only known rows can be crossed off');
select t.denied(format('update public.items set crossed = null where id = %L', t.id('dinner')), 'and never nothing at all');
select t.touches(format('update public.items set ways = ''{"event": {"from": "x", "minutes": 25}, "bags": {"mode": "taxi"}}'' where id = %L', t.id('dinner')), 1, 'editor sets how long the way takes');
select t.denied(format('update public.items set ways = ''{"anything": 1}'' where id = %L', t.id('dinner')), 'only for known rows');
select t.denied(format('update public.items set ways = ''[]'' where id = %L', t.id('dinner')), 'and in the known shape');
select t.denied(format('update public.items set ways = jsonb_build_object(''event'', repeat(''x'', 2000)) where id = %L', t.id('dinner')), 'and not without end');
select t.login('viewer');
select t.touches(format('select 1 from public.items where id = %L and crossed = array[''event'', ''bags'']', t.id('dinner')), 1, 'viewer sees what is done');
select t.touches(format('update public.items set crossed = ''{}'' where id = %L', t.id('dinner')), 0, 'viewer cannot bring it back');
select t.touches(format('update public.items set ways = ''{}'' where id = %L', t.id('dinner')), 0, 'viewer cannot change how long the way takes');
select t.login('outsider');
select t.touches('select crossed from public.items where crossed <> ''{}''', 0, 'outsider sees nothing crossed off');
select t.touches('select ways from public.items', 0, 'outsider sees no travel times');
select t.touches(format('update public.items set crossed = ''{}'' where id = %L', t.id('dinner')), 0, 'outsider cannot change it');

-- crossing off whole days
select t.login('editor');
insert into public.crossed_days (trip_id, day) values (t.id('trip'), '2030-06-01');
select t.touches(format('insert into public.crossed_days (trip_id,day) values (%L,''2030-06-01'') on conflict (trip_id,day) do nothing', t.id('trip')), 0, 'crossing a day off twice is harmless');
select t.login('viewer');
select t.touches('select * from public.crossed_days', 1, 'viewer sees which days are done');
select t.denied(format('insert into public.crossed_days (trip_id,day) values (%L,''2030-06-02'')', t.id('trip')), 'viewer cannot cross off a day');
select t.touches('delete from public.crossed_days', 0, 'viewer cannot bring a day back');
select t.login('outsider');
select t.touches('select * from public.crossed_days', 0, 'outsider sees no crossed off days');
select t.denied(format('insert into public.crossed_days (trip_id,day) values (%L,''2030-06-02'')', t.id('trip')), 'outsider cannot cross off a day');
select t.touches('delete from public.crossed_days', 0, 'outsider cannot bring a day back');
set role anon;
select set_config('request.jwt.claims', '', false);
select t.denied('select * from public.crossed_days', 'signed out: no crossed off days');
set role authenticated;
select t.login('editor');
select t.denied(format('update public.crossed_days set trip_id = %L', t.id('trip2')), 'a crossed off day cannot move to another trip');
select t.touches('delete from public.crossed_days', 1, 'editor brings the day back');

-- where a day's route starts and ends
select t.login('editor');
insert into public.day_routes (trip_id, day, start_stop) values (t.id('trip'), '2030-06-01', t.id('dinner')::text || '-out');
select t.touches(format('insert into public.day_routes (trip_id,day,end_stop) values (%L,''2030-06-01'',%L) on conflict (trip_id,day) do update set end_stop = excluded.end_stop', t.id('trip'), t.id('dinner')), 1, 'editor changes where the route ends');
select t.denied('update public.day_routes set start_stop = ''my hotel''', 'a route end is an id, never words');
select t.denied(format('update public.day_routes set trip_id = %L', t.id('trip2')), 'a route cannot move to another trip');
select t.login('viewer');
select t.touches('select * from public.day_routes', 1, 'viewer sees where the route starts');
select t.denied(format('insert into public.day_routes (trip_id,day) values (%L,''2030-06-02'')', t.id('trip')), 'viewer cannot set a route');
select t.touches('update public.day_routes set end_stop = null', 0, 'viewer cannot change a route');
select t.touches('delete from public.day_routes', 0, 'viewer cannot remove a route');
select t.login('outsider');
select t.touches('select * from public.day_routes', 0, 'outsider sees no routes');
select t.denied(format('insert into public.day_routes (trip_id,day) values (%L,''2030-06-02'')', t.id('trip')), 'outsider cannot set a route');
select t.touches('update public.day_routes set end_stop = null', 0, 'outsider cannot change a route');
select t.touches('delete from public.day_routes', 0, 'outsider cannot remove a route');
set role anon;
select set_config('request.jwt.claims', '', false);
select t.denied('select * from public.day_routes', 'signed out: no routes');
set role authenticated;
select t.login('editor');
select t.touches('delete from public.day_routes', 1, 'editor goes back to the whole day');

-- places inside an event
select t.login('editor');
insert into t.v (k, id) values ('inside', gen_random_uuid());
insert into public.item_places (id, trip_id, item_id, title, lat, lng) values (t.id('inside'), t.id('trip'), t.id('dinner'), 'Tile house', 1, 2);
select t.touches(format('update public.item_places set title = ''Wave house'', position = 3 where id = %L', t.id('inside')), 1, 'editor changes a place inside');
select t.denied(format('insert into public.item_places (trip_id,item_id,title) values (%L,%L,''  '')', t.id('trip'), t.id('dinner')), 'a place inside needs a name');
select t.denied(format('update public.item_places set lat = null where id = %L', t.id('inside')), 'and a whole position or none');
select t.denied(format('update public.item_places set trip_id = %L', t.id('trip2')), 'a place inside cannot move to another trip');
select t.denied(format('update public.item_places set item_id = %L', t.id('dinner')), 'or to another event');
select t.login('viewer');
select t.touches('select * from public.item_places', 1, 'viewer sees places inside');
select t.denied(format('insert into public.item_places (trip_id,item_id,title) values (%L,%L,''x'')', t.id('trip'), t.id('dinner')), 'viewer cannot add one');
select t.touches('update public.item_places set title = ''x''', 0, 'viewer cannot change one');
select t.touches('delete from public.item_places', 0, 'viewer cannot remove one');
select t.login('outsider');
select t.touches('select * from public.item_places', 0, 'outsider sees no places inside');
select t.denied(format('insert into public.item_places (trip_id,item_id,title) values (%L,%L,''x'')', t.id('trip'), t.id('dinner')), 'outsider cannot add one');
select t.denied(format('insert into public.item_places (trip_id,item_id,title) values (%L,%L,''x'')', t.id('trip2'), t.id('dinner')), 'nor hang one on another trip''s event through a trip of their own');
select t.touches('update public.item_places set title = ''x''', 0, 'outsider cannot change one');
select t.touches('delete from public.item_places', 0, 'outsider cannot remove one');
set role anon;
select set_config('request.jwt.claims', '', false);
select t.denied('select * from public.item_places', 'signed out: no places inside');
set role authenticated;
select t.login('editor');
insert into t.v (k, id) values ('walkabout', gen_random_uuid());
insert into public.items (id, trip_id, title) values (t.id('walkabout'), t.id('trip'), 'Walkabout');
insert into public.item_places (trip_id, item_id, title) values (t.id('trip'), t.id('walkabout'), 'Gate');
delete from public.items where id = t.id('walkabout');
select t.touches('select * from public.item_places', 1, 'places inside go with their event');
select t.touches('delete from public.item_places', 1, 'editor removes one');

-- must-do or optional
select t.login('editor');
select t.touches(format('update public.items set priority = ''must'' where id = %L', t.id('dinner')), 1, 'editor marks a must-do');
select t.denied(format('update public.items set priority = ''urgent'' where id = %L', t.id('dinner')), 'only must-do or optional');
select t.login('viewer');
select t.touches(format('select 1 from public.items where id = %L and priority = ''must''', t.id('dinner')), 1, 'viewer sees a must-do');
select t.touches(format('update public.items set priority = null where id = %L', t.id('dinner')), 0, 'viewer cannot clear it');
select t.login('outsider');
select t.touches('select priority from public.items where priority is not null', 0, 'outsider sees no marks');
select t.touches(format('update public.items set priority = null where id = %L', t.id('dinner')), 0, 'outsider cannot clear one');

-- a picked icon
select t.login('editor');
select t.touches(format('update public.items set icon = ''cupcake'' where id = %L', t.id('dinner')), 1, 'editor picks an icon');
select t.denied(format('update public.items set icon = ''<svg>'' where id = %L', t.id('dinner')), 'only icons the app knows');
select t.login('viewer');
select t.touches(format('select 1 from public.items where id = %L and icon = ''cupcake''', t.id('dinner')), 1, 'viewer sees the icon');
select t.touches(format('update public.items set icon = null where id = %L', t.id('dinner')), 0, 'viewer cannot change it');
select t.login('outsider');
select t.touches('select icon from public.items where icon is not null', 0, 'outsider sees no icons');
select t.touches(format('update public.items set icon = null where id = %L', t.id('dinner')), 0, 'outsider cannot change one');

-- the day an extra is for
select t.login('editor');
insert into t.v (k, id) values ('extra', gen_random_uuid());
insert into public.items (id, trip_id, title, extra_day) values (t.id('extra'), t.id('trip'), 'Lookout', '2030-06-02');
select t.touches(format('update public.items set extra_day = ''2030-06-03'' where id = %L', t.id('extra')), 1, 'editor moves an extra to another day');
select t.login('viewer');
select t.touches(format('select 1 from public.items where id = %L and extra_day = ''2030-06-03''', t.id('extra')), 1, 'viewer sees the day of an extra');
select t.touches(format('update public.items set extra_day = null where id = %L', t.id('extra')), 0, 'viewer cannot change it');
select t.login('outsider');
select t.touches('select extra_day from public.items where extra_day is not null', 0, 'outsider sees no extras');
select t.touches(format('update public.items set extra_day = null where id = %L', t.id('extra')), 0, 'outsider cannot change one');
select t.login('editor');
delete from public.items where id = t.id('extra');

-- ways that follow an event
select t.login('editor');
insert into t.v (k, id) select x, gen_random_uuid() from unnest(array['walk', 'show', 'theirs']) x;
insert into public.items (id, trip_id, title) values (t.id('show'), t.id('trip'), 'Show');
insert into public.items (id, trip_id, title, kind, day, travel_mode, after_item_id)
  values (t.id('walk'), t.id('trip'), 'Walk back to the hotel', 'transport', '2030-06-01', 'walk', t.id('show'));
select t.denied(format('update public.items set after_item_id = id where id = %L', t.id('walk')), 'nothing follows itself');
select t.login('viewer');
select t.touches(format('update public.items set after_item_id = null where id = %L', t.id('walk')), 0, 'viewer cannot change what a walk follows');
select t.login('outsider');
insert into public.items (id, trip_id, title) values (t.id('theirs'), t.id('trip2'), 'Theirs');
select t.touches(format('select after_item_id from public.items where trip_id = %L', t.id('trip')), 0, 'outsider cannot see what a walk follows');
select t.touches(format('update public.items set after_item_id = null where id = %L', t.id('walk')), 0, 'nor change it');
select t.denied(format('update public.items set after_item_id = %L where id = %L', t.id('show'), t.id('theirs')), 'my own walk cannot follow another trip''s event');
select t.login('editor');
select t.touches(format('delete from public.items where id = %L', t.id('show')), 1, 'the event a walk follows can be deleted');
select t.ok((select after_item_id is null and trip_id = t.id('trip') and day = '2030-06-01' from public.items where id = t.id('walk')), 'and the walk stays on its day');
delete from public.items where id = t.id('walk');

-- reminders
select t.login('editor');
insert into public.hidden_hints (trip_id, hint) values (t.id('trip'), 'checkin:1');
select t.touches(format('insert into public.hidden_hints (trip_id,hint) values (%L,''checkin:1'') on conflict (trip_id,hint) do nothing', t.id('trip')), 0, 'dismissing twice is harmless');
select t.login('viewer');
select t.touches('select * from public.hidden_hints', 1, 'viewer sees what was dismissed');
select t.denied(format('insert into public.hidden_hints (trip_id,hint) values (%L,''x'')', t.id('trip')), 'viewer cannot dismiss');
select t.touches('delete from public.hidden_hints', 0, 'viewer cannot bring a reminder back');
select t.login('outsider');
select t.touches('select * from public.hidden_hints', 0, 'outsider sees no dismissed reminders');
select t.denied(format('insert into public.hidden_hints (trip_id,hint) values (%L,''x'')', t.id('trip')), 'outsider cannot dismiss');
select t.touches('delete from public.hidden_hints', 0, 'outsider cannot bring a reminder back');
set role anon;
select set_config('request.jwt.claims', '', false);
select t.denied('select * from public.hidden_hints', 'signed out: no dismissed reminders');
set role authenticated;

-- wake-up times
select t.login('editor');
insert into public.alarms (trip_id, day, minutes_before) values (t.id('trip'), '2030-06-02', 60);
select t.touches(format('insert into public.alarms (trip_id,day,minutes_before) values (%L,''2030-06-02'',90) on conflict (trip_id,day) do update set trip_id=excluded.trip_id,day=excluded.day,minutes_before=excluded.minutes_before', t.id('trip')), 1, 'editor changes a wake-up time');
select t.denied(format('insert into public.alarms (trip_id,day,minutes_before) values (%L,''2030-06-03'',721)', t.id('trip')), 'a wake-up time stays within half a day');
select t.denied(format('insert into public.alarms (trip_id,day,minutes_before) values (%L,''2030-06-03'',60)', t.id('trip2')), 'editor cannot add one to another trip');
select t.denied(format('update public.alarms set trip_id = %L', t.id('trip2')), 'nor move one there');
select t.login('viewer');
select t.touches('select * from public.alarms where minutes_before = 90', 1, 'viewer sees the wake-up time');
select t.denied(format('insert into public.alarms (trip_id,day,minutes_before) values (%L,''2030-06-03'',60)', t.id('trip')), 'viewer cannot add a wake-up time');
select t.touches('update public.alarms set minutes_before = 5', 0, 'viewer cannot change a wake-up time');
select t.touches('delete from public.alarms', 0, 'viewer cannot remove a wake-up time');
select t.login('outsider');
select t.touches('select * from public.alarms', 0, 'outsider sees no wake-up times');
select t.denied(format('insert into public.alarms (trip_id,day,minutes_before) values (%L,''2030-06-03'',60)', t.id('trip')), 'outsider cannot add a wake-up time');
select t.touches('update public.alarms set minutes_before = 5', 0, 'outsider cannot change a wake-up time');
select t.touches('delete from public.alarms', 0, 'outsider cannot remove a wake-up time');
set role anon;
select set_config('request.jwt.claims', '', false);
select t.denied('select * from public.alarms', 'signed out: no wake-up times');
set role authenticated;

-- deleting
select t.login('editor');
select t.touches(format('delete from public.items where id = %L', t.id('flight')), 1, 'editor can delete a flight that has rides');
select t.ok((select array_agg(id) = array[t.id('dinner')] from public.items), 'its rides go with it, and nothing else does');
select t.ok(not exists (select 1 from public.option_groups), 'and so does the comparison');
insert into public.items (id, trip_id, title, kind) values (t.id('flight'), t.id('trip'), 'AAA to BBB', 'flight');
insert into public.option_groups (id, trip_id, title, flight_item_id, leg) values (t.id('group'), t.id('trip'), 'Rides', t.id('flight'), 'to_airport');
insert into public.items (trip_id, title, kind, option_group_id) values (t.id('trip'), 'Taxi', 'transport', t.id('group'));
select t.login('owner');
select t.touches(format('delete from public.trips where id = %L', t.id('trip')), 1, 'a trip with rides can be deleted');
reset role;
select t.ok(not exists (select 1 from public.items where trip_id = t.id('trip')), 'and nothing of it is left');
select t.ok(not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity), 'every table still has row-level security');
-- Live sync sends a deleted row's key to everyone, so keys may hold random ids only.
select t.ok(not exists (select 1 from pg_publication_tables p
  join pg_index i on i.indrelid = format('%I.%I', p.schemaname, p.tablename)::regclass and i.indisprimary
  join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
  where p.pubname = 'supabase_realtime' and a.atttypid <> 'uuid'::regtype), 'keys of live tables hold nothing but ids');
select t.ok(not exists (select 1 from pg_publication_tables p
  where p.pubname = 'supabase_realtime'
    and (select relreplident from pg_class where oid = format('%I.%I', p.schemaname, p.tablename)::regclass) <> 'd'), 'and deletions send the key only');
select 'PASSED ' || last_value || ' checks' as result from t.passed;
