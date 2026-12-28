-- How long before the first thing in the morning people want to wake up on a check-out or flight day.
-- The time itself is worked out from the plans, so it moves along when those move.
create table public.alarms (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  day date not null,
  minutes_before smallint not null check (minutes_before between 0 and 720),
  constraint alarms_once unique (trip_id, day)
);
revoke all on public.alarms from anon, authenticated;
grant select, insert, update, delete on public.alarms to authenticated;
grant all on public.alarms to service_role;
alter table public.alarms enable row level security;
create policy "members read" on public.alarms for select to authenticated
  using (private.is_member(trip_id));
create policy "editors add" on public.alarms for insert to authenticated
  with check (private.can_edit(trip_id));
create policy "editors change" on public.alarms for update to authenticated
  using (private.can_edit(trip_id)) with check (private.can_edit(trip_id));
create policy "editors remove" on public.alarms for delete to authenticated
  using (private.can_edit(trip_id));
create trigger keep_trip before update on public.alarms
  for each row execute function private.keep_trip();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.alarms;
  end if;
end $$;
