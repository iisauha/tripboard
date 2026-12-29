-- Places inside an event, such as two houses to see while exploring one part of town. They are a list
-- without times of their own. The key is a random id because live sync sends it to everyone.
create table public.item_places (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  item_id uuid not null,
  title text not null check (char_length(trim(title)) between 1 and 200),
  address text check (char_length(address) <= 300),
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  position double precision not null default extract(epoch from now()),
  created_at timestamptz not null default now(),
  constraint item_places_lat_lng_together check ((lat is null) = (lng is null)),
  -- Always the event's own trip, so the access rules below can go by trip_id.
  constraint item_places_item_fkey foreign key (trip_id, item_id) references public.items (trip_id, id) on delete cascade
);
create index on public.item_places (trip_id, item_id);

revoke all on public.item_places from anon, authenticated;
grant select, insert, delete on public.item_places to authenticated;
-- A place never moves to another event or trip.
grant update (title, address, lat, lng, position) on public.item_places to authenticated;
grant all on public.item_places to service_role;
alter table public.item_places enable row level security;
create policy "members read" on public.item_places for select to authenticated
  using (private.is_member(trip_id));
create policy "editors add" on public.item_places for insert to authenticated
  with check (private.can_edit(trip_id));
create policy "editors change" on public.item_places for update to authenticated
  using (private.can_edit(trip_id)) with check (private.can_edit(trip_id));
create policy "editors remove" on public.item_places for delete to authenticated
  using (private.can_edit(trip_id));

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.item_places;
  end if;
end $$;
