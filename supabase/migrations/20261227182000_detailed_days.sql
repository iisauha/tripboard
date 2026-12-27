-- Detailed days: how you get to each stop, reservation times, extra links.
-- Also a cover photo and flags for each trip.

alter table public.items
  add column reserved_time time,
  -- How you get here from the stop before.
  add column travel_mode text
    check (travel_mode in ('walk', 'transit', 'taxi', 'drive', 'bike', 'train', 'ferry')),
  add column travel_minutes integer check (travel_minutes between 0 and 2880),
  add column travel_note text check (char_length(travel_note) <= 200),
  add column optional boolean not null default false,
  add column cost_estimated boolean not null default false,
  -- Booking links beyond the main one in url. Web addresses only.
  add column links text[] not null default '{}' check (
    cardinality(links) <= 10
    and array_position(links, null) is null
    and char_length(array_to_string(links, E'\n')) <= 8000
    and array_to_string(links, E'\n') ~* '^(https?://\S+(\nhttps?://\S+)*)?$'
  );

-- Two-letter country codes, shown as flags.
alter table public.trips add column countries text[] not null default '{}' check (
  cardinality(countries) <= 12
  and array_position(countries, null) is null
  and array_to_string(countries, ',') ~ '^([A-Z]{2}(,[A-Z]{2})*)?$'
);
grant update (countries) on public.trips to authenticated;

-- The app shrinks the photo and redraws it first, which also drops any
-- location data hidden in the file.
create table public.trip_covers (
  trip_id uuid primary key references public.trips (id) on delete cascade,
  image text not null check (
    char_length(image) <= 600000
    and image ~ '^data:image/(jpeg|webp);base64,[A-Za-z0-9+/]+=*$'
  ),
  updated_at timestamptz not null default now()
);
create trigger keep_trip before update on public.trip_covers
  for each row execute function private.keep_trip();
create trigger stamp before update on public.trip_covers
  for each row execute function private.stamp();

revoke all on public.trip_covers from anon, authenticated;
grant select, insert, update, delete on public.trip_covers to authenticated;
grant all on public.trip_covers to service_role;
alter table public.trip_covers enable row level security;
create policy "members read" on public.trip_covers for select to authenticated
  using (private.is_member(trip_id));
create policy "editors add" on public.trip_covers for insert to authenticated
  with check (private.can_edit(trip_id));
create policy "editors change" on public.trip_covers for update to authenticated
  using (private.can_edit(trip_id)) with check (private.can_edit(trip_id));
create policy "editors remove" on public.trip_covers for delete to authenticated
  using (private.can_edit(trip_id));
