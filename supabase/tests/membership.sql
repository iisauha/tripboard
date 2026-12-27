-- What stays closed after someone leaves, is removed or changes role. Runs after journal.sql.
\set ON_ERROR_STOP on
reset role;
delete from public.trips;
delete from storage.objects;
delete from t.v where k not in ('owner', 'editor', 'viewer', 'outsider');
create function t.link(p_name text, p_role public.trip_role) returns void language sql as $$
  insert into t.v (k, txt) values (p_name, public.create_invite(t.id('trip'), p_role))
  on conflict (k) do update set txt = excluded.txt $$;
create function t.join(p_name text) returns uuid language sql as $$
  select public.accept_invite((select txt from t.v where k = p_name)) $$;
create function t.dead(p_name text, what text) returns void language sql as $$
  select t.denied(format('select t.join(%L)', p_name), what) $$;

set role authenticated;
select t.login('owner');
insert into t.v (k, id) values ('trip', public.create_trip('Test trip', '2030-06-01', '2030-06-09'));
select t.link('e', 'editor'), t.link('v', 'viewer'), t.link('spare', 'editor');
select t.login('editor');
select t.ok(t.join('e') = t.id('trip'), 'editor joins');
select t.login('viewer');
select t.ok(t.join('v') = t.id('trip'), 'viewer joins, and joining leaves other links working');

-- invites
select t.touches('delete from public.trip_members where user_id = auth.uid()', 1, 'viewer leaves');
select t.dead('spare', 'a link seen before leaving no longer works');
select t.login('owner');
select t.link('v', 'viewer');
select t.login('viewer');
select t.ok(t.join('v') = t.id('trip'), 'a new link lets them back in');
select t.login('owner');
select t.touches(format('update public.trip_members set role = ''owner'' where user_id = %L', t.id('editor')), 1, 'a second owner');
select t.login('editor');
select t.link('kept', 'editor');
select t.login('owner');
select t.touches(format('update public.trip_members set role = ''editor'' where user_id = %L', t.id('editor')), 1, 'the second owner steps down');
select t.ok(not exists (select 1 from public.trip_invites where used_at is null), 'links made as an owner end with the role');
select t.link('late', 'editor');
select t.touches(format('delete from public.trip_members where user_id = %L', t.id('editor')), 1, 'and is removed');
select t.login('editor');
select t.dead('kept', 'a removed owner cannot return with their own link');
select t.dead('late', 'or with a link made for someone else');
select t.login('owner');
select t.link('e', 'editor');
select t.login('editor');
select t.join('e');

-- files whose row is gone
insert into t.v (k, id) values ('doc', gen_random_uuid()), ('entry', gen_random_uuid()), ('photo', gen_random_uuid()), ('mine', gen_random_uuid());
insert into public.documents (id, trip_id, kind, title, mime_type) values (t.id('doc'), t.id('trip'), 'file', 'Ticket', 'application/pdf');
insert into public.journal_entries (id, trip_id, day, body, visibility) values (t.id('entry'), t.id('trip'), '2030-06-02', 'x', 'private');
insert into public.journal_photos (id, trip_id, entry_id) values (t.id('photo'), t.id('trip'), t.id('entry'));
insert into storage.objects (bucket_id, name) values ('trip-files', t.id('trip') || '/' || t.id('doc')), ('trip-photos', t.id('trip') || '/' || t.id('photo'));
select t.touches('delete from public.trip_members where user_id = auth.uid()', 1, 'the author leaves, and the bytes stay');
select t.login('viewer');
insert into public.journal_entries (id, trip_id, day, body, visibility) values (t.id('mine'), t.id('trip'), '2030-06-02', 'x', 'private');
select t.denied(format('insert into public.documents (id,trip_id,kind,title,mime_type,visibility) values (%L,%L,''file'',''x'',''application/pdf'',''private'')', t.id('doc'), t.id('trip')), 'a file id cannot be used again');
select t.denied(format('insert into public.journal_photos (id,trip_id,entry_id) values (%L,%L,%L)', t.id('photo'), t.id('trip'), t.id('mine')), 'a photo id cannot be used again');
select t.touches('select * from storage.objects', 0, 'so files left behind stay out of reach');
select t.denied('select * from private.retired_files', 'the list of retired files is not readable');
select t.login('owner');
select t.touches('delete from public.trips', 1, 'a trip with members and links can still be deleted');
reset role;
select 'PASSED ' || last_value || ' checks' as result from t.passed;
