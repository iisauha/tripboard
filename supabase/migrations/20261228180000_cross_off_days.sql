-- Whole days someone crossed off. Kept apart from the events' own crosses, so bringing a day back
-- leaves those exactly as they were. The key is a random id because live sync sends it to everyone.
create table public.crossed_days (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  day date not null,
  constraint crossed_days_once unique (trip_id, day)
);
revoke all on public.crossed_days from anon, authenticated;
grant select, insert, delete on public.crossed_days to authenticated;
grant all on public.crossed_days to service_role;
alter table public.crossed_days enable row level security;
create policy "members read" on public.crossed_days for select to authenticated
  using (private.is_member(trip_id));
create policy "editors cross off" on public.crossed_days for insert to authenticated
  with check (private.can_edit(trip_id));
create policy "editors bring back" on public.crossed_days for delete to authenticated
  using (private.can_edit(trip_id));

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.crossed_days;
  end if;
end $$;
