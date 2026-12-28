-- Break-in tests for reordering a day and the photo journal. Runs after tools.sql.
\set ON_ERROR_STOP on
reset role;
delete from public.trips;
insert into auth.users (id, raw_user_meta_data, raw_app_meta_data)
  select id, '{"full_name":"viewer"}', '{"provider":"google"}' from t.v where k = 'viewer' on conflict do nothing;
delete from t.v where k not in ('owner', 'editor', 'viewer', 'outsider');
set role authenticated;
select t.login('owner');
insert into t.v (k, id) values ('trip', public.create_trip('Test trip', '2030-06-01', '2030-06-09'));
reset role;
insert into public.trip_members select t.id('trip'), t.id(r), r::public.trip_role from unnest(array['editor', 'viewer']) r;
set role authenticated;
select t.login('outsider');
insert into t.v (k, id) values ('trip2', public.create_trip('Mine', '2030-06-01', '2030-06-09'));

-- reordering
create function pg_temp.change(p uuid, p_time text) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('id', id, 'seen', updated_at, 'start_time', p_time, 'position', 5)) from public.items where id = p $$;
select t.login('editor');
insert into t.v (k, id) values ('stop', gen_random_uuid());
insert into public.items (id, trip_id, title, day, start_time) values (t.id('stop'), t.id('trip'), 'Stop', '2030-06-02', '09:00');
insert into t.v (k, txt) values ('change', pg_temp.change(t.id('stop'), '10:00')::text);
select t.login('viewer');
select t.denied(format('select * from public.reorder_day(%L,''2030-06-02'',%L)', t.id('trip'), txt), 'viewer cannot reorder') from t.v where k = 'change';
select t.login('outsider');
select t.denied(format('select * from public.reorder_day(%L,''2030-06-02'',%L)', t.id('trip'), txt), 'outsider cannot reorder') from t.v where k = 'change';
select t.denied(format('select * from public.reorder_day(%L,''2030-06-02'',%L)', t.id('trip2'), txt), 'cannot reorder another trip''s stop through my own') from t.v where k = 'change';
select t.login('editor');
select t.touches(format('select * from public.reorder_day(%L,''2030-06-02'',%L)', t.id('trip'), txt), 1, 'editor can reorder') from t.v where k = 'change';
select t.ok((select start_time = '10:00' from public.items where id = t.id('stop')), 'the new time is saved');
select t.touches(format('select * from public.reorder_day(%L,''2030-06-02'',%L)', t.id('trip'), jsonb_set(pg_temp.change(t.id('stop'), '10:30'), '{0,time_fixed}', 'true')), 1, 'editor can mark a time as set');
select t.touches(format('select * from public.reorder_day(%L,''2030-06-02'',%L)', t.id('trip'), pg_temp.change(t.id('stop'), '10:00')), 1, 'a later change leaves the mark out');
select t.ok((select time_fixed and start_time = '10:00' from public.items where id = t.id('stop')), 'and the mark stays');
reset role;
alter table public.items disable trigger stamp;
update public.items set updated_at = updated_at + interval '1 second' where id = t.id('stop');
alter table public.items enable trigger stamp;
set role authenticated;
select t.denied(format('select * from public.reorder_day(%L,''2030-06-02'',%L)', t.id('trip'), txt), 'an order based on an old version is refused') from t.v where k = 'change';

-- journal
insert into t.v (k, id) values ('open', gen_random_uuid()), ('secret', gen_random_uuid());
insert into public.journal_entries (id, trip_id, day, body, visibility, created_by) values
  (t.id('open'), t.id('trip'), '2030-06-02', 'Hello', 'shared', t.id('owner')), (t.id('secret'), t.id('trip'), '2030-06-02', 'Secret', 'private', t.id('owner'));
select t.ok((select bool_and(created_by = t.id('editor')) from public.journal_entries), 'journal author cannot be faked');
insert into public.journal_photos (trip_id, entry_id) values (t.id('trip'), t.id('open')), (t.id('trip'), t.id('secret'));
insert into storage.objects (bucket_id, name) select 'trip-photos', path from public.journal_photos;
select t.denied(format('insert into storage.objects (bucket_id,name) values (''trip-photos'',%L)', t.id('trip') || '/loose'), 'no photo upload without a row');
select t.login('viewer');
select t.touches('select * from public.journal_entries', 1, 'viewer sees shared entries only');
select t.touches('select * from public.journal_photos', 1, 'and their photos only');
select t.touches('select * from storage.objects where bucket_id = ''trip-photos''', 1, 'and those stored files only');
select t.denied(format('insert into public.journal_photos (trip_id,entry_id) values (%L,%L)', t.id('trip'), t.id('open')), 'cannot add a photo to someone else''s entry');
select t.touches('delete from public.journal_entries', 0, 'viewer cannot remove someone else''s entry');
select t.login('owner');
select t.touches('select * from public.journal_entries', 1, 'even the owner cannot see a private entry');
select t.touches('select * from storage.objects where bucket_id = ''trip-photos''', 1, 'or its photo');
select t.touches('update public.journal_entries set body = ''x''', 0, 'owner cannot rewrite someone else''s entry');
select t.login('outsider');
select t.touches('select * from public.' || x, 0, 'outsider sees no ' || x) from unnest(array['journal_entries', 'journal_photos']) x;
select t.touches('select * from storage.objects', 0, 'outsider sees no photo files');
select t.touches('delete from storage.objects', 0, 'outsider cannot delete photo files');
select t.denied(format('insert into public.journal_entries (trip_id,day,body,visibility) values (%L,''2030-06-02'',''x'',''private'')', t.id('trip')), 'outsider cannot write in the journal');
select t.denied(format('insert into public.journal_photos (trip_id,entry_id) values (%L,%L)', t.id('trip2'), t.id('open')), 'cannot attach a photo to another trip''s entry through my own');
select t.login('editor');
select t.touches('delete from public.trip_members where user_id = auth.uid()', 1, 'an author can leave');
select t.touches('select * from storage.objects', 0, 'photo access ends on leaving');
select t.login('owner');
select t.touches('delete from public.journal_entries', 1, 'owner can remove a shared entry left behind');
reset role;
select t.ok(not exists (select 1 from public.journal_entries), 'private entries are erased on leaving');
set role anon;
select set_config('request.jwt.claims', '', false);
select t.denied('select * from public.' || x, 'signed out: no ' || x) from unnest(array['journal_entries', 'journal_photos']) x;
select t.denied('select public.reorder_day(null, null, ''[]'')', 'signed out: cannot reorder');
reset role;
select t.ok(not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity), 'every table still has row-level security');
