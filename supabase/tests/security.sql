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
insert into auth.users (id, raw_user_meta_data)
  select id, json_build_object('full_name', k)::jsonb from t.v;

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
insert into public.reservations (trip_id, item_id, traveler_id, visibility, confirmation_code)
  select tr.id, it.id, me.id, x.v::public.visibility, x.c from (values ('private','PRIV'),('shared','SHARE')) x(v,c),
  t.v tr, t.v it, t.v me where tr.k='trip' and it.k='item' and me.k='editor';
select t.denied(format('insert into public.reservations (trip_id,item_id,traveler_id,visibility) select %L, id, (select id from t.v where k=''outsider''), ''shared'' from t.v where k=''item''', id), 'no booking for a non-member') from t.v where k='trip';
select t.denied(format('insert into public.items (trip_id,title,url) values (%L,''x'',''javascript:alert(1)'')', id), 'script links are refused') from t.v where k='trip';
select t.touches('delete from public.trips', 0, 'editor cannot delete the trip');
select t.denied(format('select public.create_invite(%L)', id), 'editor cannot invite') from t.v where k='trip';
select t.touches('update public.trip_members set role=''owner''', 0, 'editor cannot promote self');

select t.login('owner');
select t.ok((select array_agg(confirmation_code) from public.reservations) = array['SHARE'], 'even the owner cannot see a private booking');
select t.touches('update public.reservations set visibility=''shared'' where confirmation_code=''PRIV''', 0, 'owner cannot expose a private booking');
select t.denied(format('insert into public.reservations (trip_id,item_id,traveler_id,visibility) select %L, id, (select id from t.v where k=''editor''), ''private'' from t.v where k=''item''', id), 'no hidden bookings under another name') from t.v where k='trip';

select t.login('viewer');
select t.touches('select * from public.items', 1, 'viewer can read');
select t.touches('update public.items set title=''hacked''', 0, 'viewer cannot edit');
select t.touches('delete from public.items', 0, 'viewer cannot delete');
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

-- outsider with a trip of their own
select t.login('outsider');
insert into t.v (k, id) values ('trip2', public.create_trip('Mine', '2030-03-01', '2030-03-02'));
select t.touches('select * from public.trips', 1, 'outsider sees only their own trip');
select t.touches('select * from public.items', 0, 'outsider sees no items');
select t.touches('select * from public.flights', 0, 'outsider sees no flights');
select t.touches('select * from public.reservations', 0, 'outsider sees no bookings');
select t.touches('select * from public.trip_members', 1, 'outsider sees only own membership');
select t.touches('select * from public.profiles', 1, 'outsider sees only own profile');
select t.touches('select id from public.trip_invites', 0, 'outsider sees no invites');
select t.touches('update public.items set title=''hacked''', 0, 'outsider cannot edit');
select t.denied(format('insert into public.items (trip_id,title) values (%L,''x'')', id), 'outsider cannot add') from t.v where k='trip';
select t.denied(format('insert into public.trip_members values (%L, auth.uid(), ''owner'')', id), 'outsider cannot add self') from t.v where k='trip';
select t.denied(format('insert into public.reservations (trip_id,item_id,traveler_id) values (%L,(select id from t.v where k=''item''),auth.uid())', id), 'cannot attach to another trip''s item') from t.v where k='trip2';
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
select t.ok((select array_agg(confirmation_code) from public.reservations) = array['SHARE'], 'private bookings are erased on leaving');

-- signed out
set role anon;
select set_config('request.jwt.claims', '', false);
select t.denied('select * from public.' || x, 'signed out: no ' || x)
  from unnest(array['profiles','trips','trip_members','trip_invites','trip_cities','option_groups','items','flights','reservations','flight_lookups','flight_lookup_calls']) x;
select t.denied('select public.create_trip(''x'',''2030-01-01'',''2030-01-02'')', 'signed out: cannot create trips');
select t.denied('select public.accept_invite(''x'')', 'signed out: cannot join');
reset role;

set role authenticated;
select t.login('owner');
select t.touches('delete from public.trips', 1, 'owner can delete the trip');
reset role;
select t.ok(not exists (select 1 from public.reservations), 'deleting a trip removes its bookings');
select t.ok(not exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r' and not c.relrowsecurity), 'every table has row-level security');
select 'PASSED ' || last_value || ' checks' as result from t.passed;
