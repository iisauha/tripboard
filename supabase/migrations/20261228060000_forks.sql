-- A fork in the road: from some point in a day there are two plans, each with any
-- number of events. One is on and the other waits, and switching swaps all of it.

create table public.forks (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  day date not null,
  -- Where it sits in the day, in minutes like items.position. Kept for when a plan is empty.
  position double precision not null default 0,
  reason text check (char_length(reason) between 1 and 80),   -- "If it rains"
  plan text not null default 'A' check (plan in ('A', 'B')),  -- the one that is on
  created_at timestamptz not null default now(),
  unique (trip_id, id)
);
create index on public.forks (trip_id);

-- `fork_branch` is which of the two plans an event belongs to and never changes with a
-- switch. `plan` keeps its meaning everywhere else: 'A' is on the itinerary, 'B' waits.
alter table public.items
  add column fork_id uuid,
  add column fork_branch text check (fork_branch in ('A', 'B')),
  add constraint items_fork_fkey foreign key (trip_id, fork_id)
    references public.forks (trip_id, id) on delete set null (fork_id);
create index on public.items (trip_id, fork_id);

-- Keeps an event's day and plan in step with its fork, whoever writes the row.
create function private.sit_in_fork() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_fork public.forks;
begin
  -- Moved to another day, or the fork was removed. One that was waiting goes to the
  -- places without a day, so removing a plan never deletes anything.
  if tg_op = 'UPDATE' and old.fork_id is not null
    and (new.fork_id is null or (new.fork_id = old.fork_id and new.day is distinct from old.day)) then
    new.fork_id := null;
    if old.plan = 'B' and new.day is not distinct from old.day then
      new.day := null;
      new.end_day := null;
    end if;
    new.plan := 'A';
  end if;
  if new.fork_id is null then
    new.fork_branch := null;
    return new;
  end if;
  -- The lock keeps an event added during a switch from landing in the wrong plan.
  select * into v_fork from public.forks where id = new.fork_id and trip_id = new.trip_id for share;
  if not found then
    raise exception 'That plan is gone' using errcode = '23503';
  end if;
  if new.kind = 'flight' or exists (select 1 from public.option_groups
      where id = new.option_group_id and flight_item_id is not null) then
    raise exception 'Flights and airport rides stay in both plans' using errcode = '23514';
  end if;
  new.day := v_fork.day;
  if new.end_day <= new.day then
    new.end_day := null;
  end if;
  new.fork_branch := coalesce(new.fork_branch, 'B');
  new.plan := case when new.fork_branch = v_fork.plan then 'A' else 'B' end;
  return new;
end $$;
create trigger sit_in_fork before insert or update on public.items
  for each row execute function private.sit_in_fork();

-- Switching is one change to the fork. Its events follow in the same transaction.
create function private.switch_plan() returns trigger
language plpgsql set search_path = '' as $$
begin
  update public.items set plan = case when fork_branch = new.plan then 'A' else 'B' end
    where trip_id = new.trip_id and fork_id = new.id;
  return null;
end $$;
create trigger switch_plan after update of plan on public.forks
  for each row when (new.plan is distinct from old.plan) execute function private.switch_plan();
create trigger keep_trip before update on public.forks
  for each row execute function private.keep_trip();

-- Starts a fork with these events as plan A. A Plan B saved for the whole day before
-- forks existed becomes its plan B. Runs with the caller's own rights.
create function public.start_fork(p_trip uuid, p_day date, p_items uuid[], p_reason text) returns uuid
language plpgsql set search_path = '' as $$
declare
  v_id uuid;
  v_count integer;
  v_position double precision;
begin
  if not private.can_edit(p_trip) then
    raise exception 'Only an editor can add a plan B' using errcode = '42501';
  end if;
  perform 1 from public.items where id = any (p_items) and trip_id = p_trip for update;
  select count(*), min(coalesce(extract(epoch from start_time) / 60, nullif(position, 0))) into v_count, v_position
    from public.items where id = any (p_items) and trip_id = p_trip and day = p_day and plan = 'A' and fork_id is null;
  if v_count = 0 or v_count is distinct from cardinality(p_items) then
    raise exception 'Those events have changed. Look at the day again.' using errcode = '23514';
  end if;
  insert into public.forks (trip_id, day, position, reason)
    values (p_trip, p_day, coalesce(v_position, 0), nullif(trim(p_reason), '')) returning id into v_id;
  update public.items set fork_id = v_id, fork_branch = 'A' where id = any (p_items);
  update public.items set fork_id = v_id, fork_branch = 'B'
    where trip_id = p_trip and day = p_day and plan = 'B' and fork_id is null and option_group_id is null and kind <> 'flight';
  return v_id;
end $$;

-- As before, and a backup now also takes the event's place in its plan.
create or replace function public.swap_backup(p_item uuid) returns void
language plpgsql set search_path = '' as $$
declare
  v_group public.option_groups;
  v_in public.items;
  v_out public.items;
begin
  select g.* into v_group from public.option_groups g
    join public.items i on i.option_group_id = g.id and i.trip_id = g.trip_id
    where i.id = p_item for update of g;
  if not found or not private.can_edit(v_group.trip_id) then
    raise exception 'Only an editor can swap in a backup' using errcode = '42501';
  end if;
  if v_group.flight_item_id is not null then
    raise exception 'Airport rides are picked with choose_option' using errcode = '23514';
  end if;
  select * into v_in from public.items where id = p_item for update;
  if v_in.day is not null then
    -- Already on the itinerary, perhaps because someone else just swapped it in.
    update public.option_groups set chosen_item_id = p_item where id = v_group.id;
    return;
  end if;
  -- The one on a day is the event, even if it was put there by hand and never chosen.
  select * into v_out from public.items where option_group_id = v_group.id and day is not null
    order by (id = v_group.chosen_item_id) desc nulls last limit 1 for update;
  if v_in.kind = 'flight' or v_out.kind = 'flight'
    or (v_out.id is not null and (v_in.kind = 'lodging') <> (v_out.kind = 'lodging')) then
    raise exception 'A stay can only be swapped with a stay' using errcode = '23514';
  end if;

  -- The day comes from the event as it is now, since it may have moved since the
  -- group was made. An item's own time wins, so swapping back restores a reservation.
  update public.items set
    day = coalesce(v_out.day, v_group.day, day),
    end_day = case when kind = 'lodging' then
      case when v_out.end_day > v_out.day then v_out.end_day
        when end_day > coalesce(v_out.day, v_group.day, day) then end_day end end,
    start_time = coalesce(v_in.start_time, case when v_out.id is null then v_group.start_time else v_out.start_time end),
    end_time = case when v_in.start_time is null and v_in.end_time is null then v_out.end_time else v_in.end_time end,
    position = coalesce(v_out.position, position),
    fork_id = v_out.fork_id, fork_branch = v_out.fork_branch,
    plan = 'A'
    where id = p_item;
  -- Its times stay on it, for the way back.
  update public.items set day = null where id = v_out.id;
  update public.option_groups set chosen_item_id = p_item,
    day = coalesce(v_out.day, day), start_time = case when v_out.day is null then start_time else v_out.start_time end
    where id = v_group.id;
end $$;

-- ---------------------------------------------------------------- access
revoke all on public.forks from anon, authenticated;
grant select, insert, delete, update (reason, plan) on public.forks to authenticated;
grant all on public.forks to service_role;
alter table public.forks enable row level security;
create policy "members read" on public.forks for select to authenticated
  using (private.is_member(trip_id));
create policy "editors add" on public.forks for insert to authenticated
  with check (private.can_edit(trip_id));
create policy "editors change" on public.forks for update to authenticated
  using (private.can_edit(trip_id)) with check (private.can_edit(trip_id));
create policy "editors remove" on public.forks for delete to authenticated
  using (private.can_edit(trip_id));

revoke execute on function public.start_fork(uuid, date, uuid[], text),
  private.sit_in_fork(), private.switch_plan() from public, anon, authenticated;
grant execute on function public.start_fork(uuid, date, uuid[], text) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.forks;
  end if;
end $$;
