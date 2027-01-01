-- Where someone wants a day's route to start and end. Each is the id of a stop as the app builds
-- the day, such as an event or a place inside it. Empty means the day's own first or last stop.
create table public.day_routes (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  day date not null,
  start_stop text check (start_stop ~ '^[0-9a-f-]{36}(-[a-z]{2,5})?$'),
  end_stop text check (end_stop ~ '^[0-9a-f-]{36}(-[a-z]{2,5})?$'),
  constraint day_routes_once unique (trip_id, day)
);
revoke all on public.day_routes from anon, authenticated;
grant select, insert, update, delete on public.day_routes to authenticated;
grant all on public.day_routes to service_role;
alter table public.day_routes enable row level security;
create policy "members read" on public.day_routes for select to authenticated
  using (private.is_member(trip_id));
create policy "editors add" on public.day_routes for insert to authenticated
  with check (private.can_edit(trip_id));
create policy "editors change" on public.day_routes for update to authenticated
  using (private.can_edit(trip_id)) with check (private.can_edit(trip_id));
create policy "editors remove" on public.day_routes for delete to authenticated
  using (private.can_edit(trip_id));
create trigger keep_trip before update on public.day_routes
  for each row execute function private.keep_trip();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.day_routes;
  end if;
end $$;
