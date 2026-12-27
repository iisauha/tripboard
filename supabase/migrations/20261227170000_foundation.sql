-- Tripboard foundation: trips, membership, invites, itinerary, reservations.
-- Every table has row-level security. Signed-out users get nothing.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create type public.trip_role as enum ('owner', 'editor', 'viewer');
create type public.item_kind as enum ('activity', 'food', 'flight', 'lodging', 'transport', 'note');
create type public.item_status as enum ('idea', 'to_book', 'booked', 'done');
create type public.visibility as enum ('shared', 'private');

-- ---------------------------------------------------------------- tables
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  created_at timestamptz not null default now()
);

create table public.trips (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  start_date date not null,
  end_date date not null,
  home_currency text not null default 'USD' check (home_currency ~ '^[A-Z]{3}$'),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date and end_date - start_date <= 365)
);

create table public.trip_members (
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.trip_role not null,
  joined_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);
create index on public.trip_members (user_id);

-- Only a hash of the invite token is stored. The link itself is shown once.
create table public.trip_invites (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  token_hash bytea not null unique,
  role public.trip_role not null check (role <> 'owner'),
  expires_at timestamptz not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  used_by uuid references auth.users (id) on delete set null,
  used_at timestamptz
);
create index on public.trip_invites (trip_id);

create table public.trip_cities (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  time_zone text not null check (char_length(time_zone) between 1 and 64),
  arrive_on date,
  leave_on date,
  position double precision not null default 0,
  unique (trip_id, id),
  check (leave_on is null or arrive_on is null or leave_on >= arrive_on)
);

-- "Seven dinner options for one night"
create table public.option_groups (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  chosen_item_id uuid,
  unique (trip_id, id)
);

create table public.items (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  city_id uuid,
  option_group_id uuid,
  kind public.item_kind not null default 'activity',
  status public.item_status not null default 'idea',
  title text not null check (char_length(title) between 1 and 200),
  notes text check (char_length(notes) <= 5000),
  address text check (char_length(address) <= 300),
  url text check (url ~* '^https?://' and char_length(url) <= 2000),
  day date,                       -- null means it sits in the ideas list
  start_time time,                -- local time in the city
  end_time time,
  plan text not null default 'A' check (plan in ('A', 'B')),
  position double precision not null default 0,
  cost_per_person numeric(10, 2) check (cost_per_person >= 0),
  currency text check (currency ~ '^[A-Z]{3}$'),
  -- Google allows storing the place ID indefinitely, other place content not.
  google_place_id text check (char_length(google_place_id) <= 400),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (trip_id, id),
  -- The composite keys make it impossible to point at another trip's rows.
  foreign key (trip_id, city_id) references public.trip_cities (trip_id, id)
    on delete set null (city_id),
  foreign key (trip_id, option_group_id) references public.option_groups (trip_id, id)
    on delete set null (option_group_id)
);
create index on public.items (trip_id, day, position);
create index on public.items (trip_id, city_id);
create index on public.items (trip_id, option_group_id);

alter table public.option_groups
  add foreign key (trip_id, chosen_item_id) references public.items (trip_id, id)
  on delete set null (chosen_item_id);

-- Real instants plus each airport's own time zone, so flight lengths are right.
create table public.flights (
  item_id uuid primary key,
  trip_id uuid not null,
  flight_number text not null check (flight_number ~ '^[A-Z0-9]{2,3} ?[0-9]{1,4}[A-Z]?$'),
  from_airport text not null check (from_airport ~ '^[A-Z]{3}$'),
  to_airport text not null check (to_airport ~ '^[A-Z]{3}$'),
  departs_at timestamptz not null,
  arrives_at timestamptz not null,
  from_time_zone text not null check (char_length(from_time_zone) <= 64),
  to_time_zone text not null check (char_length(to_time_zone) <= 64),
  from_terminal text check (char_length(from_terminal) <= 20),
  to_terminal text check (char_length(to_terminal) <= 20),
  live_status text check (char_length(live_status) <= 40),
  status_checked_at timestamptz,
  foreign key (trip_id, item_id) references public.items (trip_id, id) on delete cascade,
  check (arrives_at > departs_at)
);
create index on public.flights (trip_id);

-- One row per person per booking. Never put passport or card numbers here.
create table public.reservations (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null,
  item_id uuid not null,
  traveler_id uuid not null references public.profiles (id) on delete cascade,
  visibility public.visibility not null default 'private',
  provider text check (char_length(provider) <= 120),
  confirmation_code text check (char_length(confirmation_code) <= 60),
  seat text check (char_length(seat) <= 20),
  notes text check (char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (trip_id, item_id) references public.items (trip_id, id) on delete cascade
);
create index on public.reservations (trip_id, item_id);
create index on public.reservations (traveler_id);

-- --------------------------------------------------------------- helpers
create function private.role_in(p_trip uuid, p_user uuid) returns public.trip_role
language sql stable security definer set search_path = '' as $$
  select role from public.trip_members where trip_id = p_trip and user_id = p_user
$$;

create function private.my_role(p_trip uuid) returns public.trip_role
language sql stable security definer set search_path = '' as $$
  select role from public.trip_members
  where trip_id = p_trip and user_id = (select auth.uid())
$$;

create function private.is_member(p_trip uuid) returns boolean
language sql stable set search_path = '' as $$
  select private.my_role(p_trip) is not null
$$;

create function private.can_edit(p_trip uuid) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(private.my_role(p_trip) in ('owner', 'editor'), false)
$$;

create function private.is_owner(p_trip uuid) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(private.my_role(p_trip) = 'owner', false)
$$;

create function private.shares_trip_with(p_other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.trip_members me
    join public.trip_members other using (trip_id)
    where me.user_id = (select auth.uid()) and other.user_id = p_other
  )
$$;

-- -------------------------------------------------------------- triggers
create function private.on_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), 'Traveler'), 80));
  return new;
end $$;
create trigger on_new_user after insert on auth.users
  for each row execute function private.on_new_user();

create function private.stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger stamp before update on public.trips
  for each row execute function private.stamp();
create trigger stamp before update on public.items
  for each row execute function private.stamp();
create trigger stamp before update on public.reservations
  for each row execute function private.stamp();

create function private.set_creator() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.created_by := auth.uid();
  return new;
end $$;
create trigger set_creator before insert on public.items
  for each row execute function private.set_creator();

-- Rows never move between trips.
create function private.keep_trip() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.trip_id is distinct from old.trip_id then
    raise exception 'trip_id cannot change' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger keep_trip before update on public.trip_cities
  for each row execute function private.keep_trip();
create trigger keep_trip before update on public.option_groups
  for each row execute function private.keep_trip();
create trigger keep_trip before update on public.items
  for each row execute function private.keep_trip();
create trigger keep_trip before update on public.flights
  for each row execute function private.keep_trip();
create trigger keep_trip before update on public.reservations
  for each row execute function private.keep_trip();

-- A trip always keeps an owner. Locking the trip stops two owners leaving at once.
create function private.keep_an_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner') then
    perform 1 from public.trips where id = old.trip_id for update;
    if found and not exists (
      select 1 from public.trip_members
      where trip_id = old.trip_id and role = 'owner' and user_id <> old.user_id
    ) then
      raise exception 'A trip needs at least one owner' using errcode = '23514';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger keep_an_owner before update or delete on public.trip_members
  for each row execute function private.keep_an_owner();

-- Someone who leaves should not leave private bookings behind.
create function private.on_member_left() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.reservations
  where trip_id = old.trip_id and traveler_id = old.user_id and visibility = 'private';
  return null;
end $$;
create trigger on_member_left after delete on public.trip_members
  for each row execute function private.on_member_left();

-- ------------------------------------------- actions the app can call
create function public.create_trip(p_title text, p_start date, p_end date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_trip uuid;
begin
  if v_user is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  insert into public.trips (title, start_date, end_date, created_by)
  values (trim(p_title), p_start, p_end, v_user) returning id into v_trip;
  insert into public.trip_members (trip_id, user_id, role) values (v_trip, v_user, 'owner');
  return v_trip;
end $$;

create function public.create_invite(p_trip uuid, p_role public.trip_role default 'editor')
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not private.is_owner(p_trip) then
    raise exception 'Only an owner can invite people' using errcode = '42501';
  end if;
  insert into public.trip_invites (trip_id, token_hash, role, expires_at, created_by)
  values (p_trip, sha256(convert_to(v_token, 'UTF8')), p_role, now() + interval '3 days', auth.uid());
  return v_token;
end $$;

create function public.accept_invite(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_invite public.trip_invites;
begin
  if v_user is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  -- The row lock means two people cannot both use one link.
  select * into v_invite from public.trip_invites
  where token_hash = sha256(convert_to(p_token, 'UTF8')) for update;
  if not found then
    raise exception 'This invite link is not valid' using errcode = 'P0002';
  end if;
  if private.role_in(v_invite.trip_id, v_user) is not null then
    return v_invite.trip_id;
  end if;
  if v_invite.used_at is not null or v_invite.expires_at <= now() then
    raise exception 'This invite link is not valid' using errcode = 'P0002';
  end if;
  insert into public.trip_members (trip_id, user_id, role)
  values (v_invite.trip_id, v_user, v_invite.role);
  update public.trip_invites set used_by = v_user, used_at = now() where id = v_invite.id;
  return v_invite.trip_id;
end $$;

-- ------------------------------------------------------------ permissions
revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon;

grant execute on function public.create_trip(text, date, date),
  public.create_invite(uuid, public.trip_role), public.accept_invite(text) to authenticated;
grant execute on function private.role_in(uuid, uuid), private.my_role(uuid),
  private.is_member(uuid), private.can_edit(uuid), private.is_owner(uuid),
  private.shares_trip_with(uuid) to authenticated;

grant select, update (display_name) on public.profiles to authenticated;
grant select, delete, update (title, start_date, end_date, home_currency)
  on public.trips to authenticated;
grant select, delete, update (role) on public.trip_members to authenticated;
grant select (id, trip_id, role, expires_at, created_by, created_at, used_by, used_at), delete
  on public.trip_invites to authenticated;
grant select, insert, update, delete
  on public.trip_cities, public.option_groups, public.items, public.flights, public.reservations
  to authenticated;
grant all on all tables in schema public to service_role;

alter table public.profiles enable row level security;
alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.trip_invites enable row level security;
alter table public.trip_cities enable row level security;
alter table public.option_groups enable row level security;
alter table public.items enable row level security;
alter table public.flights enable row level security;
alter table public.reservations enable row level security;

create policy "see self and travel companions" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or private.shares_trip_with(id));
create policy "rename self" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "members read" on public.trips for select to authenticated
  using (private.is_member(id));
create policy "editors update" on public.trips for update to authenticated
  using (private.can_edit(id)) with check (private.can_edit(id));
create policy "owners delete" on public.trips for delete to authenticated
  using (private.is_owner(id));

create policy "members read" on public.trip_members for select to authenticated
  using (private.is_member(trip_id));
create policy "owners change roles" on public.trip_members for update to authenticated
  using (private.is_owner(trip_id)) with check (private.is_owner(trip_id));
create policy "owners remove, anyone leaves" on public.trip_members for delete to authenticated
  using (private.is_owner(trip_id) or user_id = (select auth.uid()));

create policy "owners read" on public.trip_invites for select to authenticated
  using (private.is_owner(trip_id));
create policy "owners revoke" on public.trip_invites for delete to authenticated
  using (private.is_owner(trip_id));

do $$
declare t text;
begin
  foreach t in array array['trip_cities', 'option_groups', 'items', 'flights'] loop
    execute format('create policy "members read" on public.%I for select to authenticated using (private.is_member(trip_id))', t);
    execute format('create policy "editors add" on public.%I for insert to authenticated with check (private.can_edit(trip_id))', t);
    execute format('create policy "editors change" on public.%I for update to authenticated using (private.can_edit(trip_id)) with check (private.can_edit(trip_id))', t);
    execute format('create policy "editors remove" on public.%I for delete to authenticated using (private.can_edit(trip_id))', t);
  end loop;
end $$;

-- Private bookings are visible only to the traveler, not even to the owner.
create policy "read shared or own" on public.reservations for select to authenticated
  using (private.is_member(trip_id)
    and (visibility = 'shared' or traveler_id = (select auth.uid())));
create policy "editors add" on public.reservations for insert to authenticated
  with check (private.can_edit(trip_id)
    and private.role_in(trip_id, traveler_id) is not null
    and (visibility = 'shared' or traveler_id = (select auth.uid())));
create policy "editors change" on public.reservations for update to authenticated
  using (private.can_edit(trip_id)
    and (visibility = 'shared' or traveler_id = (select auth.uid())))
  with check (private.can_edit(trip_id)
    and private.role_in(trip_id, traveler_id) is not null
    and (visibility = 'shared' or traveler_id = (select auth.uid())));
create policy "editors remove" on public.reservations for delete to authenticated
  using (private.can_edit(trip_id)
    and (visibility = 'shared' or traveler_id = (select auth.uid())));

-- ------------------------------------------------------------- live sync
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.trips, public.trip_members,
      public.trip_cities, public.option_groups, public.items, public.flights, public.reservations;
  end if;
end $$;
