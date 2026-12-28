-- Tries to break in as an outsider, viewer, editor and owner.
\set ON_ERROR_STOP on
create schema t;
grant usage on schema t to public;
create table t.v (k text primary key, id uuid, txt text);
grant all on t.v to public;
create sequence t.passed; grant all on sequence t.passed to public;

create function t.login(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', coalesce(
    (select json_build_object('sub', id)::text from t.v where k = p), ''), false);
end $$;
create function t.ok(b boolean, what text) returns void language plpgsql as $$
begin
  if b is not true then raise exception 'FAILED: %', what; end if;
  perform nextval('t.passed');
  raise notice 'ok  %', what;
end $$;
-- Passes when the statement errors.
create function t.denied(q text, what text) returns void language plpgsql as $$
begin
  begin execute q;
  exception when others then
    if sqlstate like '42%' and sqlstate <> '42501' then raise; end if; -- broken test, not a denial
    perform t.ok(true, what || ' [' || sqlstate || ']'); return;
  end;
  raise exception 'FAILED (was allowed): %', what;
end $$;
-- Passes when the statement touches no rows.
create function t.touches(q text, n int, what text) returns void language plpgsql as $$
declare c int;
begin
  execute q; get diagnostics c = row_count;
  perform t.ok(c = n, what || ' (' || c || ' rows)');
end $$;

insert into t.v (k, id) select k, gen_random_uuid()
  from unnest(array['owner','editor','viewer','outsider']) k;
update private.settings set max_accounts = 4;
select t.denied('insert into auth.users (id, raw_app_meta_data) values (gen_random_uuid(), ''{"provider":"email"}'')', 'email sign-ups are refused');
insert into auth.users (id, raw_user_meta_data, raw_app_meta_data)
  select id, json_build_object('full_name', k)::jsonb, '{"provider":"google"}' from t.v;
select t.denied('insert into auth.users (id, raw_app_meta_data) values (gen_random_uuid(), ''{"provider":"google"}'')', 'sign-ups stop at the account limit');

set role authenticated;
-- set up a trip through the same calls the app uses
select t.login('owner');
insert into t.v (k, id) values ('trip', public.create_trip('Test trip', '2030-06-01', '2030-06-09'));
insert into t.v (k, txt) select 'editlink', public.create_invite(id, 'editor') from t.v where k='trip';
insert into t.v (k, txt) select 'viewlink', public.create_invite(id, 'viewer') from t.v where k='trip';
insert into t.v (k, txt) select 'oldlink', public.create_invite(id, 'viewer') from t.v where k='trip';
select t.denied(format('select public.create_invite(%L, ''owner'')', id), 'owner-level invites are refused') from t.v where k='trip';
select t.denied('select token_hash from public.trip_invites', 'token hashes are not readable');

select t.login('editor');
select t.touches('select * from public.trips', 0, 'not visible before joining');
select t.ok(public.accept_invite((select txt from t.v where k='editlink')) = (select id from t.v where k='trip'), 'join by link');
select t.ok(public.accept_invite((select txt from t.v where k='editlink')) is not null, 'reopening my own link is harmless');
select t.login('outsider');
select t.denied(format('select public.accept_invite(%L)', txt), 'used link cannot be reused') from t.v where k='editlink';
select t.denied('select public.accept_invite(''guess'')', 'guessed link fails');
reset role;
update public.trip_invites set expires_at = now() - interval '1 second'
  where token_hash = (select sha256(convert_to(txt,'UTF8')) from t.v where k='oldlink');
set role authenticated;
select t.denied(format('select public.accept_invite(%L)', txt), 'expired link fails') from t.v where k='oldlink';
select t.login('viewer');
select t.ok(public.accept_invite((select txt from t.v where k='viewlink')) is not null, 'viewer joins');

-- content
select t.login('editor');
insert into t.v (k, id) values ('item', gen_random_uuid());
insert into public.items (id, trip_id, title, kind, created_by)
  select (select id from t.v where k='item'), id, 'Flight', 'flight', (select id from t.v where k='owner') from t.v where k='trip';
select t.ok((select created_by from public.items) = (select id from t.v where k='editor'), 'author cannot be faked');
insert into public.flights values ((select id from t.v where k='item'), (select id from t.v where k='trip'),
  'XX 1234','JFK','ORD','2030-06-05 10:00-04','2030-06-05 11:00-05','America/New_York','America/Chicago');
select t.ok((select arrives_at - departs_at from public.flights) = interval '2 hours', 'New York to Chicago is 2 hours');
select t.ok(public.save_reservation(tr.id, it.id, me.id, x.v::public.visibility, 'Air', x.c, '12A', 'aisle') is not null, 'editor saves a ' || x.v || ' booking') from (values ('private','PRIV'),('shared','SHARE')) x(v,c),
  t.v tr, t.v it, t.v me where tr.k='trip' and it.k='item' and me.k='editor';
select t.denied(format('insert into public.reservations (trip_id,item_id,traveler_id,visibility) select %L, id, (select id from t.v where k=''outsider''), ''shared'' from t.v where k=''item''', id), 'no booking for a non-member') from t.v where k='trip';
select t.denied(format('insert into public.items (trip_id,title,url) values (%L,''x'',''javascript:alert(1)'')', id), 'script links are refused') from t.v where k='trip';
-- detailed days, flags and cover photos
select t.touches($$update public.items set reserved_time='15:00', travel_mode='walk', travel_minutes=20, optional=true,
  links=array['https://example.com/a','http://example.com/b'] where title='Flight'$$, 1, 'editor adds stop details');
select t.denied($$update public.items set links=array['https://example.com','javascript:alert(1)']$$, 'script links are refused in the link list');
select t.denied($$update public.items set links=array[E'https://example.com\njavascript:alert(1)']$$, 'script links cannot hide behind a line break');
select t.denied($$update public.items set links=array['https://example.com', null]$$, 'empty links are refused');
select t.denied($$update public.items set travel_mode='teleport'$$, 'unknown travel mode is refused');
select t.touches($$update public.trips set countries=array['PT','ES']$$, 1, 'editor sets flags');
select t.denied($$update public.trips set countries=array['<b>']$$, 'flags must be country codes');
insert into public.trip_covers (trip_id, image) select id, 'data:image/jpeg;base64,AAAA' from t.v where k='trip';
select t.denied($$update public.trip_covers set image='data:image/svg+xml;base64,AAAA'$$, 'covers must be photos');
select t.denied($$update public.trip_covers set image='https://example.com/track.jpg'$$, 'covers cannot load from elsewhere');
select t.denied($$update public.trip_covers set image='data:image/jpeg;base64,' || repeat('A', 600000)$$, 'huge covers are refused');
select t.touches('update public.items set lat=48.8, lng=2.3', 1, 'editor can place an item on the map');
select t.denied('update public.items set lng=null', 'half a coordinate is refused');
select t.denied('update public.items set lat=91', 'impossible coordinates are refused');
select t.touches('delete from public.trips', 0, 'editor cannot delete the trip');
select t.denied(format('select public.create_invite(%L)', id), 'editor cannot invite') from t.v where k='trip';
select t.touches('update public.trip_members set role=''owner''', 0, 'editor cannot promote self');

select t.login('owner');
select t.ok((select array_agg(confirmation_code || seat || notes) from public.trip_reservations((select id from t.v where k='trip'))) = array['SHARE12Aaisle'], 'even the owner cannot see a private booking');
select t.touches('update public.reservations set visibility=''shared'' where visibility=''private''', 0, 'owner cannot expose a private booking');
reset role;
insert into t.v (k, id) select 'privbooking', id from public.reservations where visibility = 'private';
select t.ok(not exists (select 1 from public.reservations where position('SHARE'::bytea in sealed) > 0 or position('PRIV'::bytea in sealed) > 0), 'booking codes are not stored readable');
set role authenticated;
select t.denied(format('select public.save_reservation(%L,(select id from t.v where k=''item''),auth.uid(),''shared'',null,''x'',null,null,%L)', tr.id, b.id), 'owner cannot overwrite a private booking') from t.v tr, t.v b where tr.k='trip' and b.k='privbooking';
select t.denied('select private.booking_key()', 'the booking key is not readable');
select t.denied('select * from vault.decrypted_secrets', 'the vault is not readable');
select t.denied('update private.settings set max_accounts = 99', 'members cannot raise the account limit');
select t.denied(format('insert into public.reservations (trip_id,item_id,traveler_id,visibility) select %L, id, (select id from t.v where k=''editor''), ''private'' from t.v where k=''item''', id), 'no hidden bookings under another name') from t.v where k='trip';

select t.login('viewer');
select t.touches('select * from public.items', 1, 'viewer can read');
select t.touches(format('select * from public.trip_reservations(%L)', id), 1, 'viewer reads only the shared booking') from t.v where k='trip';
select t.denied(format('select public.save_reservation(%L,(select id from t.v where k=''item''),auth.uid(),''shared'',null,''x'',null,null)', id), 'viewer cannot save a booking') from t.v where k='trip';
select t.touches('update public.items set title=''hacked''', 0, 'viewer cannot edit');
select t.touches('delete from public.items', 0, 'viewer cannot delete');
select t.touches('select * from public.trip_covers', 1, 'viewer sees the cover');
select t.touches('delete from public.trip_covers', 0, 'viewer cannot remove the cover');
select t.denied(format('insert into public.items (trip_id,title) values (%L,''x'')', id), 'viewer cannot add') from t.v where k='trip';

-- flight lookup: only the server role gets in, and the limits hold
select t.login('viewer');
select t.denied('select * from public.flight_lookups', 'saved lookups are not readable');
select t.denied('select * from public.flight_lookup_calls', 'lookup history is not readable');
select t.denied('insert into public.flight_lookups values (''XX1'', ''2030-06-05'', ''[]'')', 'saved lookups cannot be faked');
select t.denied('delete from public.flight_lookup_calls', 'the usage count cannot be reset');
select t.denied('select public.begin_flight_lookup(auth.uid(), auth.uid(), ''XX1'', ''2030-06-05'')', 'lookups only start through the function');
select t.denied('select public.save_flight_lookup(''XX1'', ''2030-06-05'', ''[]'')', 'results only come from the function');
reset role;
create function t.look(who text, num text, d date default '2030-06-05') returns text language sql as $$
  select public.begin_flight_lookup((select id from t.v where k = who), (select id from t.v where k = 'trip'), num, d) ->> 'state'
$$;
grant usage on schema t to service_role; grant all on t.v to service_role;
set role service_role;
select t.ok(t.look('outsider', 'XX1') = 'denied', 'outsider cannot look up a flight');
select t.ok(t.look('viewer', 'XX1') = 'denied', 'viewer cannot use up lookups');
select t.ok(public.begin_flight_lookup(null, null, 'XX1', '2030-06-05') ->> 'state' = 'denied', 'missing user is refused');
select t.ok(not exists (select 1 from public.flight_lookup_calls), 'refusals do not use up lookups');
select t.ok(t.look('editor', 'XX1') = 'go', 'editor can look up a flight');
select public.save_flight_lookup('XX1', '2030-06-05', '[{"from":"JFK"}]');
select t.ok(t.look('owner', 'XX1') = 'cached', 'a repeat uses the saved answer');
select t.ok((select count(*) from public.flight_lookup_calls) = 1, 'a saved answer costs nothing');
update public.flight_lookups set fetched_at = now() - interval '4 days';
select t.ok(t.look('owner', 'XX1') = 'go', 'an old answer is looked up again');
update public.flight_lookups set fetched_at = now() - interval '8 days';
select t.look('owner', 'XX2');
select t.ok(not exists (select 1 from public.flight_lookups), 'answers are erased after 7 days');
insert into public.flight_lookup_calls (user_id) select id from t.v, generate_series(1, 14) where k = 'editor';
select t.ok(t.look('editor', 'XX3') = 'limit', 'daily limit per person');
select t.ok(t.look('owner', 'XX3') = 'go', 'one person at the limit does not block others');
insert into public.flight_lookup_calls (called_at) select now() - interval '10 days' from generate_series(1, 180);
select t.ok(t.look('owner', 'XX4') = 'limit', 'monthly limit for everyone');
reset role;
set role authenticated;

-- Google: only the server role gets in, it starts switched off, and the limits hold
select t.login('owner');
select t.denied('select * from public.' || x, 'not readable: ' || x) from unnest(array['google_switch', 'google_calls']) x;
select t.denied('update public.google_switch set is_on = true', 'an owner cannot switch Google on');
select t.denied('delete from public.google_calls', 'the Google count cannot be reset');
select t.denied('select public.begin_google_call(auth.uid(), auth.uid(), ''map'')', 'Google is only asked through the function');
reset role;
create function t.google(who text, kind text) returns text language sql as $$
  select public.begin_google_call((select id from t.v where k = who), (select id from t.v where k = 'trip'), kind) $$;
set role service_role;
select t.ok(t.google('owner', 'suggest') = 'off', 'Google starts switched off');
select t.denied('update public.google_switch set is_on = true', 'the function cannot switch Google on either');
reset role;
update public.google_switch set is_on = true;
set role service_role;
select t.ok(t.google('outsider', x) = 'denied', 'outsider cannot ask Google: ' || x) from unnest(array['suggest', 'place', 'map']) x;
select t.ok(t.google('viewer', 'suggest') = 'denied', 'viewer cannot use up searches');
select t.ok(public.begin_google_call(null, null, 'map') = 'denied', 'missing user is refused by Google too');
select t.denied('select t.google(''owner'', ''photo'')', 'unknown kinds are refused');
select t.ok(not exists (select 1 from public.google_calls), 'refusals are not counted');
select t.ok(t.google('viewer', 'map') = 'go' and t.google('editor', 'suggest') = 'go', 'members see the map and editors search');
insert into public.google_calls (kind) select 'suggest' from generate_series(1, 198);
select t.ok(t.google('editor', 'suggest') = 'go', 'request 200 of the day goes through');
select t.ok(t.google('owner', 'suggest') = 'limit', 'request 201 does not, for anyone');
select t.ok(t.google('owner', 'place') = 'go', 'each kind has its own limit');
insert into public.google_calls (kind, called_at) select 'place', now() - interval '10 days' from generate_series(1, 5999);
select t.ok(t.google('owner', 'place') = 'limit', 'the monthly limit holds');
reset role;
update public.google_switch set is_on = false;
set role service_role;
select t.ok(t.google('owner', 'map') = 'off', 'switching off stops everything at once');
reset role;
set role authenticated;

-- outsider with a trip of their own
select t.login('outsider');
insert into t.v (k, id) values ('trip2', public.create_trip('Mine', '2030-03-01', '2030-03-02'));
select t.touches('select * from public.trips', 1, 'outsider sees only their own trip');
select t.touches('select * from public.items', 0, 'outsider sees no items');
select t.touches('select * from public.flights', 0, 'outsider sees no flights');
select t.touches('select * from public.reservations', 0, 'outsider sees no bookings');
select t.touches(format('select * from public.trip_reservations(%L)', id), 0, 'outsider cannot read booking codes') from t.v where k='trip';
select t.denied(format('select public.save_reservation(%L,(select id from t.v where k=''item''),auth.uid(),''shared'',null,''x'',null,null)', id), 'outsider cannot save a booking') from t.v where k='trip';
select t.touches('select * from public.trip_members', 1, 'outsider sees only own membership');
select t.touches('select * from public.profiles', 1, 'outsider sees only own profile');
select t.touches('select id from public.trip_invites', 0, 'outsider sees no invites');
select t.touches('update public.items set title=''hacked''', 0, 'outsider cannot edit');
select t.denied(format('insert into public.items (trip_id,title) values (%L,''x'')', id), 'outsider cannot add') from t.v where k='trip';
select t.denied(format('insert into public.trip_members values (%L, auth.uid(), ''owner'')', id), 'outsider cannot add self') from t.v where k='trip';
select t.denied(format('insert into public.reservations (trip_id,item_id,traveler_id) values (%L,(select id from t.v where k=''item''),auth.uid())', id), 'cannot attach to another trip''s item') from t.v where k='trip2';
select t.touches('select * from public.trip_covers', 0, 'outsider sees no covers');
select t.touches('delete from public.trip_covers', 0, 'outsider cannot remove a cover');
select t.denied(format('insert into public.trip_covers (trip_id,image) values (%L,''data:image/jpeg;base64,AAAA'')', id), 'outsider cannot add a cover') from t.v where k='trip';
insert into public.trip_covers (trip_id, image) select id, 'data:image/jpeg;base64,BBBB' from t.v where k='trip2';
select t.denied(format('update public.trip_covers set trip_id=%L', id), 'cannot move a cover to another trip') from t.v where k='trip';
insert into public.items (trip_id, title) select id, 'mine' from t.v where k='trip2';
select t.denied(format('update public.items set trip_id=%L', id), 'cannot move a row into another trip') from t.v where k='trip';

-- owner rules
select t.login('owner');
select t.denied('delete from public.trip_members where user_id = auth.uid()', 'last owner cannot leave');
select t.denied('update public.trip_members set role=''viewer'' where user_id = auth.uid()', 'last owner cannot step down');
select t.denied('insert into public.trips (title,start_date,end_date) values (''x'',''2030-01-01'',''2030-01-02'')', 'trips are only made through create_trip');

select t.login('editor');
select t.touches('delete from public.trip_members where user_id = auth.uid()', 1, 'a member can leave');
select t.touches('select * from public.trips', 0, 'access ends on leaving');
reset role;
select t.ok((select array_agg(private.unseal(sealed) ->> 'confirmation_code') from public.reservations) = array['SHARE'], 'private bookings are erased on leaving');
update public.reservations set sealed = 'broken';
set role authenticated;
select t.login('owner');
select t.ok((select count(*) = 1 and bool_and(confirmation_code is null) from public.trip_reservations((select id from t.v where k='trip'))), 'a damaged booking does not break the list');
reset role;

-- signed out
set role anon;
select set_config('request.jwt.claims', '', false);
select t.denied('select * from public.' || x, 'signed out: no ' || x)
  from unnest(array['profiles','trips','trip_members','trip_invites','trip_cities','option_groups','items','flights','reservations','flight_lookups','flight_lookup_calls','google_switch','google_calls','trip_covers']) x;
select t.denied('select public.create_trip(''x'',''2030-01-01'',''2030-01-02'')', 'signed out: cannot create trips');
select t.denied('select public.accept_invite(''x'')', 'signed out: cannot join');
select t.denied('select * from public.trip_reservations(gen_random_uuid())', 'signed out: cannot read booking codes');
reset role;

set role authenticated;
select t.login('owner');
select t.touches('delete from public.trips', 1, 'owner can delete the trip');
reset role;
select t.ok(not exists (select 1 from public.reservations), 'deleting a trip removes its bookings');
select t.ok(not exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r' and not c.relrowsecurity), 'every table has row-level security');
select 'PASSED ' || last_value || ' checks' as result from t.passed;
