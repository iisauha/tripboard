-- 1. Save a new order for one day in a single step.
-- 2. A photo journal.

-- ------------------------------------------------------------ day order
-- Runs as the caller, so row-level security applies. Each change names the version
-- of the stop it was based on. If anyone edited a stop since, nothing is saved.
-- Returns the new versions, which is what an undo needs.
create function public.reorder_day(p_trip uuid, p_day date, p_changes jsonb)
returns table (id uuid, updated_at timestamptz)
language plpgsql set search_path = '' as $$
declare
  v_wanted integer := jsonb_array_length(p_changes);
  v_done integer;
begin
  if not private.can_edit(p_trip) then
    raise exception 'Only an editor can reorder a day' using errcode = '42501';
  end if;
  return query
    update public.items i
    set start_time = c.start_time, end_time = c.end_time, position = c.position,
      travel_minutes = c.travel_minutes, travel_note = c.travel_note
    from jsonb_to_recordset(p_changes) as c(id uuid, seen timestamptz, start_time time, end_time time,
      position double precision, travel_minutes integer, travel_note text)
    where i.id = c.id and i.trip_id = p_trip and i.day = p_day and i.updated_at = c.seen
    returning i.id, i.updated_at;
  get diagnostics v_done = row_count;
  if v_done <> v_wanted then
    -- Not 40001: the API would keep retrying it.
    raise exception 'Someone changed this day' using errcode = 'P0001';
  end if;
end $$;

-- --------------------------------------------------------------- journal
create table public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  day date not null,
  body text check (char_length(body) between 1 and 5000),
  visibility public.visibility not null default 'shared',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (trip_id, id)
);
create index on public.journal_entries (trip_id, day);

create table public.journal_photos (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null,
  entry_id uuid not null,
  path text generated always as (trip_id::text || '/' || id::text) stored unique,
  created_at timestamptz not null default now(),
  foreign key (trip_id, entry_id) references public.journal_entries (trip_id, id) on delete cascade
);
create index on public.journal_photos (trip_id, entry_id);

-- The app shrinks photos to under half a megabyte, so 300 fit well inside the free plan.
create function private.limit_photos() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.trips where id = new.trip_id for update;
  if (select count(*) from public.journal_photos where trip_id = new.trip_id) >= 300 then
    raise exception 'This trip already has 300 journal photos' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger limit_photos before insert on public.journal_photos
  for each row execute function private.limit_photos();
create trigger set_creator before insert on public.journal_entries
  for each row execute function private.set_creator();

create function private.on_member_left_journal() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.journal_entries where trip_id = old.trip_id and visibility = 'private'
    and (created_by = old.user_id or created_by is null);
  return null;
end $$;
create trigger on_member_left_journal after delete on public.trip_members
  for each row execute function private.on_member_left_journal();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('trip-photos', 'trip-photos', false, 1048576, array['image/jpeg']);

-- ----------------------------------------------------------- permissions
revoke all on public.journal_entries, public.journal_photos from anon, authenticated;
revoke execute on function public.reorder_day(uuid, date, jsonb), private.limit_photos(),
  private.on_member_left_journal() from public, anon, authenticated;
grant execute on function public.reorder_day(uuid, date, jsonb) to authenticated;
grant select, insert, delete, update (day, body, visibility) on public.journal_entries to authenticated;
grant select, insert, delete on public.journal_photos to authenticated;
grant all on public.journal_entries, public.journal_photos to service_role;

alter table public.journal_entries enable row level security;
alter table public.journal_photos enable row level security;

-- Only the author changes an entry. The trip's owner can also remove a shared one.
create policy "read shared or own" on public.journal_entries for select to authenticated
  using (private.may_read(trip_id, visibility, created_by));
create policy "add" on public.journal_entries for insert to authenticated
  with check (private.may_change(trip_id, visibility, created_by));
create policy "author changes" on public.journal_entries for update to authenticated
  using (created_by = (select auth.uid()) and private.may_change(trip_id, visibility, created_by))
  with check (created_by = (select auth.uid()) and private.may_change(trip_id, visibility, created_by));
create policy "author or owner removes" on public.journal_entries for delete to authenticated
  using ((created_by = (select auth.uid()) and private.is_member(trip_id))
    or (visibility = 'shared' and private.is_owner(trip_id)));

-- Photos follow their entry. The inner query is itself limited by the entry's rules.
create policy "follow the entry" on public.journal_photos for select to authenticated
  using (exists (select 1 from public.journal_entries e where e.id = entry_id));
create policy "author adds" on public.journal_photos for insert to authenticated
  with check (exists (select 1 from public.journal_entries e where e.id = entry_id
    and e.created_by = (select auth.uid())
    and private.may_change(e.trip_id, e.visibility, e.created_by)));
create policy "author or owner removes" on public.journal_photos for delete to authenticated
  using (exists (select 1 from public.journal_entries e where e.id = entry_id
    and (e.created_by = (select auth.uid()) or (e.visibility = 'shared' and private.is_owner(e.trip_id)))));

create policy "trip photos: read" on storage.objects for select to authenticated
  using (bucket_id = 'trip-photos'
    and exists (select 1 from public.journal_photos p where p.path = objects.name));
create policy "trip photos: upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'trip-photos'
    and exists (select 1 from public.journal_photos p
      join public.journal_entries e on e.id = p.entry_id
      where p.path = objects.name and e.created_by = (select auth.uid())
        and private.may_change(e.trip_id, e.visibility, e.created_by)));
create policy "trip photos: remove" on storage.objects for delete to authenticated
  using (bucket_id = 'trip-photos'
    and exists (select 1 from public.journal_photos p
      join public.journal_entries e on e.id = p.entry_id
      where p.path = objects.name and (e.created_by = (select auth.uid())
        or (e.visibility = 'shared' and private.is_owner(e.trip_id)))));

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.journal_entries, public.journal_photos;
  end if;
end $$;
