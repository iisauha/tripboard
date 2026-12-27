-- One schedule from start to finish: check-out dates, rides to and from airports,
-- and reminders someone has dismissed.

-- Set on a stay. end_time is then the check-out time on that day.
alter table public.items
  add column end_day date,
  add constraint items_end_day_check check (end_day >= day);

alter table public.items drop constraint items_travel_mode_check;
alter table public.items add constraint items_travel_mode_check
  check (travel_mode in ('walk', 'transit', 'taxi', 'drive', 'bike', 'train', 'ferry', 'shuttle'));

-- A group with a flight holds the rides to compare for one end of that flight.
alter table public.option_groups
  add column flight_item_id uuid,
  add column leg text check (leg in ('to_airport', 'from_airport')),
  -- To the airport: how long before departure to be there.
  -- From the airport: how long after landing you walk out.
  add column buffer_minutes integer check (buffer_minutes between 0 and 720),
  add constraint option_groups_ride_check check ((flight_item_id is null) = (leg is null)),
  add constraint option_groups_one_per_leg unique (flight_item_id, leg),
  add constraint option_groups_flight_fkey foreign key (trip_id, flight_item_id)
    references public.items (trip_id, id) on delete cascade;
create index on public.option_groups (trip_id, flight_item_id);

-- Deleting a flight takes its rides along, instead of leaving them in the ideas list.
create function private.remove_rides() returns trigger
language plpgsql set search_path = '' as $$
begin
  delete from public.items i using public.option_groups g
    where g.flight_item_id = old.id and i.trip_id = g.trip_id and i.option_group_id = g.id;
  return null;
end $$;
revoke execute on function private.remove_rides() from public, anon, authenticated;
-- Triggers run in name order. The capital A puts this before the foreign keys' own
-- "RI_" triggers, which remove the group and would hide which rides belonged to it.
create trigger "A_remove_rides" after delete on public.items
  for each row when (old.kind = 'flight') execute function private.remove_rides();

-- Which "easy to forget" reminders this trip no longer wants to see.
create table public.hidden_hints (
  trip_id uuid not null references public.trips (id) on delete cascade,
  hint text not null check (char_length(hint) between 1 and 160),
  primary key (trip_id, hint)
);
revoke all on public.hidden_hints from anon, authenticated;
grant select, insert, delete on public.hidden_hints to authenticated;
grant all on public.hidden_hints to service_role;
alter table public.hidden_hints enable row level security;
create policy "members read" on public.hidden_hints for select to authenticated
  using (private.is_member(trip_id));
create policy "editors hide" on public.hidden_hints for insert to authenticated
  with check (private.can_edit(trip_id));
create policy "editors bring back" on public.hidden_hints for delete to authenticated
  using (private.can_edit(trip_id));

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.hidden_hints;
  end if;
end $$;
