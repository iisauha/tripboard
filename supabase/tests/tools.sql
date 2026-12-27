-- Same break-in tests for voting, costs, lists and documents. Runs after security.sql.
\set ON_ERROR_STOP on
reset role;
delete from public.trips;
delete from t.v where k not in ('owner', 'editor', 'viewer', 'outsider');
create function t.id(p text) returns uuid language sql as $$ select id from t.v where k = p $$;
create function t.expense(p_trip uuid, p_id uuid, p_amount numeric, p_payer uuid, p_shares jsonb) returns uuid language sql as $$
  select public.save_expense(p_trip, p_id, 'Dinner', 'food', p_amount, 'EUR', 1.1, '2030-06-02', p_payer, null, p_shares) $$;

set role authenticated;
select t.login('owner');
insert into t.v (k, id) values ('trip', public.create_trip('Test trip', '2030-06-01', '2030-06-09'));
insert into t.v (k, txt) select r, public.create_invite(t.id('trip'), r::public.trip_role) from unnest(array['editor','viewer']) r
  on conflict (k) do update set txt = excluded.txt;
select t.login('editor');
select t.ok(public.accept_invite((select txt from t.v where k = 'editor')) = t.id('trip'), 'editor joins');
select t.login('viewer');
select t.ok(public.accept_invite((select txt from t.v where k = 'viewer')) = t.id('trip'), 'viewer joins');
select t.login('outsider');
insert into t.v (k, id) values ('trip2', public.create_trip('Mine', '2030-03-01', '2030-03-02'));

-- voting
select t.login('editor');
insert into t.v (k, id) values ('group', gen_random_uuid()), ('a', gen_random_uuid()), ('b', gen_random_uuid()), ('loose', gen_random_uuid());
insert into public.option_groups (id, trip_id, title, day, start_time) values (t.id('group'), t.id('trip'), 'Dinner', '2030-06-02', '20:00');
insert into public.items (id, trip_id, title, option_group_id) values (t.id('a'), t.id('trip'), 'Option a', t.id('group')), (t.id('b'), t.id('trip'), 'Option b', t.id('group')), (t.id('loose'), t.id('trip'), 'Loose', null);
select t.login('viewer');
insert into public.option_votes (trip_id, item_id) values (t.id('trip'), t.id('a'));
select t.ok((select user_id from public.option_votes) = t.id('viewer'), 'a viewer can vote');
select t.denied(format('insert into public.option_votes (trip_id,item_id) values (%L,%L)', t.id('trip'), t.id('a')), 'one vote per person per option');
select t.denied(format('insert into public.option_votes (trip_id,item_id,user_id) values (%L,%L,%L)', t.id('trip'), t.id('b'), t.id('owner')), 'cannot vote as someone else');
select t.denied(format('select public.choose_option(%L,%L)', t.id('group'), t.id('a')), 'viewer cannot choose the winner');
select t.login('owner');
select t.touches('delete from public.option_votes', 0, 'cannot remove someone else''s vote');
select t.login('editor');
select t.denied(format('select public.choose_option(%L,%L)', t.id('group'), t.id('loose')), 'winner must be one of the options');
select public.choose_option(t.id('group'), t.id('a'));
select public.choose_option(t.id('group'), t.id('b'));
select t.ok((select day is null from public.items where id = t.id('a')) and (select day = '2030-06-02' and start_time = '20:00' from public.items where id = t.id('b')), 'only the winner sits on the day');

-- costs
insert into t.v (k, id) values ('cost', t.expense(t.id('trip'), null, 25.01, t.id('editor'), jsonb_build_object(t.id('editor'), 12.51, t.id('owner'), 12.50)));
select t.ok((select sum(amount) from public.expense_shares) = 25.01, 'an editor can split a cost');
select t.denied(format('select t.expense(%L,null,25,%L,%L)', t.id('trip'), t.id('editor'), jsonb_build_object(t.id('editor'), 10)), 'shares must add up');
select t.denied(format('select t.expense(%L,null,25,%L,%L)', t.id('trip'), t.id('editor'), jsonb_build_object(t.id('editor'), 35, t.id('owner'), -10)), 'no negative shares');
select t.denied(format('select t.expense(%L,null,25,%L,%L)', t.id('trip'), t.id('outsider'), jsonb_build_object(t.id('editor'), 25)), 'payer must be on the trip');
select t.denied(format('select t.expense(%L,null,25,%L,%L)', t.id('trip'), t.id('editor'), jsonb_build_object(t.id('outsider'), 25)), 'sharer must be on the trip');
select t.denied('update public.expenses set amount = 1', 'expenses are only changed through save_expense');
select t.denied('update public.expense_shares set amount = 1', 'shares are only changed through save_expense');
select t.denied('update public.trips set home_currency = ''GBP''', 'home currency is fixed once money is recorded');
insert into public.trip_budgets values (t.id('trip'), 3000);

-- lists and documents
insert into public.trip_lists (trip_id, title, visibility) values (t.id('trip'), 'Shared list', 'shared'), (t.id('trip'), 'Editor secret', 'private');
insert into public.list_items (trip_id, list_id, label) select trip_id, id, title from public.trip_lists;
insert into t.v (k, id) values ('pdf', gen_random_uuid()), ('pdf2', gen_random_uuid());
insert into public.documents (id, trip_id, kind, title, mime_type, visibility, created_by) values
  (t.id('pdf'), t.id('trip'), 'file', 'Private ticket', 'application/pdf', 'private', t.id('owner')),
  (t.id('pdf2'), t.id('trip'), 'file', 'Shared ticket', 'application/pdf', 'shared', t.id('owner'));
select t.ok((select bool_and(created_by = t.id('editor')) from public.documents), 'document author cannot be faked');
insert into storage.objects (bucket_id, name) select 'trip-files', path from public.documents;
select t.denied(format('insert into storage.objects (bucket_id,name) values (''trip-files'',%L)', t.id('trip') || '/loose.pdf'), 'no upload without a document row');
select t.denied(format('insert into public.documents (trip_id,kind,title,url) values (%L,''link'',''x'',''javascript:alert(1)'')', t.id('trip')), 'script links are refused in documents');
select t.denied(format('insert into public.documents (trip_id,kind,title,mime_type) values (%L,''file'',''x'',''text/html'')', t.id('trip')), 'web pages are refused as files');
select t.touches(format('update public.documents set item_id = %L where title = ''Private ticket''', t.id('a')), 1, 'a ticket can be attached to an event');

select t.login('owner');
select t.touches('select * from public.trip_lists', 1, 'even the owner cannot see a private list');
select t.touches('select * from public.list_items', 1, 'or its entries');
select t.touches('select * from public.documents', 1, 'or a private document');
select t.touches('select * from storage.objects', 1, 'or its stored file');
select t.touches('update public.documents set title = ''x'' where title = ''Private ticket''', 0, 'owner cannot change a private document');
select t.denied('update public.documents set visibility = ''private''', 'cannot hide someone else''s shared document');
select t.denied('update public.trip_lists set visibility = ''private''', 'cannot hide someone else''s shared list');
select t.touches('delete from storage.objects', 1, 'an editor can remove a shared file only');

select t.login('viewer');
select t.touches('select * from public.expenses', 1, 'viewer can read costs');
select t.denied(format('select t.expense(%L,null,25,%L,%L)', t.id('trip'), t.id('viewer'), jsonb_build_object(t.id('viewer'), 25)), 'viewer cannot add a cost');
select t.touches('delete from public.expenses', 0, 'viewer cannot delete a cost');
select t.touches('update public.trip_budgets set amount = 1', 0, 'viewer cannot change the budget');
select t.touches('update public.list_items set done = true', 0, 'viewer cannot tick a shared list');
select t.denied(format('insert into public.trip_lists (trip_id,title) values (%L,''x'')', t.id('trip')), 'viewer cannot add a shared list');
insert into public.trip_lists (trip_id, title, visibility) values (t.id('trip'), 'Viewer list', 'private');
insert into public.list_items (trip_id, list_id, label) select trip_id, id, 'Socks' from public.trip_lists where title = 'Viewer list';
select t.touches('update public.list_items set done = true', 1, 'viewer can use their own packing list');
select t.denied(format('insert into public.documents (trip_id,kind,title,body,visibility) values (%L,''note'',''x'',''x'',''shared'')', t.id('trip')), 'viewer cannot add a shared document');
select t.touches(format('insert into public.documents (trip_id,item_id,kind,title,body,visibility) values (%L,%L,''note'',''Viewer note'',''x'',''private'')', t.id('trip'), t.id('a')), 1, 'viewer can attach something private to an event');
select t.touches('select * from public.documents where item_id is not null', 1, 'but not see another person''s private ticket on it');
select t.touches('delete from public.documents where title = ''Viewer note''', 1, 'and remove their own again');

-- outsider
select t.login('outsider');
select t.touches('select * from public.' || x, 0, 'outsider sees no ' || x)
  from unnest(array['option_votes','trip_budgets','expenses','expense_shares','trip_lists','list_items','documents']) x;
select t.touches('select * from storage.objects', 0, 'outsider sees no files');
select t.touches('delete from storage.objects', 0, 'outsider cannot delete files');
select t.touches('delete from public.expenses', 0, 'outsider cannot delete costs');
select t.denied(format('insert into storage.objects (bucket_id,name) values (''trip-files'',%L)', t.id('trip') || '/' || t.id('pdf2')), 'outsider cannot upload to the trip');
select t.denied(format('insert into public.option_votes (trip_id,item_id) values (%L,%L)', t.id('trip'), t.id('a')), 'outsider cannot vote');
select t.denied(format('insert into public.option_votes (trip_id,item_id) values (%L,%L)', t.id('trip2'), t.id('a')), 'cannot vote on another trip''s item through my own');
select t.denied(format('select public.choose_option(%L,%L)', t.id('group'), t.id('a')), 'outsider cannot choose');
select t.denied(format('select t.expense(%L,null,25,%L,%L)', t.id('trip'), t.id('editor'), jsonb_build_object(t.id('editor'), 25)), 'outsider cannot add a cost');
select t.denied(format('select t.expense(%L,%L,25,%L,%L)', t.id('trip2'), t.id('cost'), t.id('outsider'), jsonb_build_object(t.id('outsider'), 25)), 'cannot rewrite another trip''s cost through my own');
select t.denied(format('insert into public.trip_budgets values (%L, 1)', t.id('trip')), 'outsider cannot set the budget');
select t.denied(format('insert into public.trip_lists (trip_id,title,visibility) values (%L,''x'',''private'')', t.id('trip')), 'outsider cannot add a list');
select t.denied(format('insert into public.list_items (trip_id,list_id,label) select %L, l.id, ''x'' from (select %L::uuid id) l', t.id('trip'), gen_random_uuid()), 'outsider cannot add list entries');
select t.denied(format('insert into public.documents (trip_id,kind,title,body,visibility) values (%L,''note'',''x'',''x'',''private'')', t.id('trip')), 'outsider cannot add a document');
select t.denied(format('insert into public.documents (trip_id,item_id,kind,title,body,visibility) values (%L,%L,''note'',''x'',''x'',''private'')', t.id('trip2'), t.id('a')), 'cannot attach to another trip''s event through my own');

-- leaving
select t.login('editor');
select t.touches('delete from public.trip_members where user_id = auth.uid()', 1, 'a member with costs can leave');
select t.touches('select * from storage.objects', 0, 'file access ends on leaving');
reset role;
select t.ok(not exists (select 1 from public.documents where visibility = 'private') and not exists (select 1 from public.trip_lists where title = 'Editor secret'), 'private lists and documents are erased on leaving');
select t.ok((select count(*) from public.expense_shares) = 2, 'shared costs survive someone leaving');
set role authenticated;
select t.login('owner');
select t.ok(t.expense(t.id('trip'), t.id('cost'), 30, t.id('editor'), jsonb_build_object(t.id('editor'), 15, t.id('owner'), 15)) = t.id('cost'), 'a cost with a former member can still be corrected');
select t.denied(format('select t.expense(%L,null,25,%L,%L)', t.id('trip'), t.id('editor'), jsonb_build_object(t.id('owner'), 25)), 'but no new cost for them');

-- signed out
set role anon;
select set_config('request.jwt.claims', '', false);
select t.denied('select * from public.' || x, 'signed out: no ' || x)
  from unnest(array['option_votes','trip_budgets','expenses','expense_shares','trip_lists','list_items','documents']) x;
select t.touches('select * from storage.objects', 0, 'signed out: no files');
select t.denied('select public.choose_option(null, null)', 'signed out: cannot choose');
select t.denied('select public.save_expense(null,null,null,null,null,null,null,null,null,null,null)', 'signed out: cannot add a cost');
reset role;

delete from auth.users where id = t.id('viewer');
select t.ok(not exists (select 1 from public.trip_lists where title = 'Viewer list'), 'deleting an account erases its private lists');
select t.ok(not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity), 'every table still has row-level security');
select 'PASSED ' || last_value || ' checks' as result from t.passed;
