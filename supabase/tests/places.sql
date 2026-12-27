-- Break-in tests for destinations and their photos. Runs after journal.sql.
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
select t.login('editor');
create function pg_temp.photo(p_url text, p_page text, p_credit text) returns text language sql as $$
  select format('update public.trip_cities set photo_url=%L, photo_page=%L, photo_credit=%L', p_url, p_page, p_credit) $$;
insert into t.v (k, txt) values ('photo', pg_temp.photo('https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/V.jpg/1280px-V.jpg', 'https://commons.wikimedia.org/wiki/File:V.jpg', 'Alex, CC0'));
insert into public.trip_cities (trip_id, name, arrive_on, leave_on) values (t.id('trip'), 'One', '2030-06-01', '2030-06-04'), (t.id('trip'), 'Two', '2030-06-04', '2030-06-09');
select t.touches(txt, 2, 'editor can set a photo') from t.v where k = 'photo';
select t.denied(pg_temp.photo(u, 'https://commons.wikimedia.org/wiki/File:V.jpg', 'x'), 'photo address refused: ' || u) from unnest(array[
  'https://example.com/a.jpg', 'http://upload.wikimedia.org/wikipedia/commons/a.jpg', 'https://upload.wikimedia.org.example.com/wikipedia/commons/a.jpg',
  'https://upload.wikimedia.org/wikipedia/commons/a"b.jpg', 'data:image/png;base64,x']) u;
select t.denied(pg_temp.photo('https://upload.wikimedia.org/wikipedia/commons/a.jpg', u, 'x'), 'photo page refused: ' || u) from unnest(array['javascript:alert(1)', 'https://example.com/']) u;
select t.denied(pg_temp.photo('https://upload.wikimedia.org/wikipedia/commons/a.jpg', 'https://commons.wikimedia.org/wiki/File:V.jpg', null), 'a photo needs its credit');
select t.login('viewer');
select t.touches('select * from public.trip_cities', 2, 'viewer sees destinations');
select t.touches(txt, 0, 'viewer cannot change a photo') from t.v where k = 'photo';
select t.denied(format('insert into public.trip_cities (trip_id,name) values (%L,''x'')', t.id('trip')), 'viewer cannot add a destination');
select t.touches('delete from public.trip_cities', 0, 'viewer cannot remove a destination');
select t.login('outsider');
select t.touches('select * from public.trip_cities', 0, 'outsider sees no destinations');
select t.touches(txt, 0, 'outsider cannot change a photo') from t.v where k = 'photo';
select t.touches('delete from public.trip_cities', 0, 'outsider cannot remove a destination');
select t.denied(format('insert into public.trip_cities (trip_id,name) values (%L,''x'')', t.id('trip')), 'outsider cannot add a destination');
reset role;
set role anon;
select set_config('request.jwt.claims', '', false);
select t.denied('select * from public.trip_cities', 'signed out: no destinations');
reset role;
select 'PASSED ' || last_value || ' checks' as result from t.passed;
