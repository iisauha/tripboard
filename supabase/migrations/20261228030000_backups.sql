-- Backups for an event: other places to eat, or something easier when tired.
-- An event and its backups are one option group. The chosen item is on the
-- itinerary, and the rest wait without a day. Saved groups already fit this.

-- When to use it: "if it's full", "if it rains".
alter table public.items add column backup_reason text
  check (char_length(backup_reason) between 1 and 80);

-- Gives an event a group to keep its backups in, or returns the one it has.
-- Runs with the caller's own rights, so the access rules on both tables apply.
create function public.backup_group(p_item uuid) returns uuid
language plpgsql set search_path = '' as $$
declare
  v_item public.items;
  v_id uuid;
begin
  -- The lock stops two people from each starting a group for one event.
  select * into v_item from public.items where id = p_item for update;
  if not found or not private.can_edit(v_item.trip_id) then
    raise exception 'Only an editor can add a backup' using errcode = '42501';
  end if;
  if v_item.kind = 'flight' or exists (select 1 from public.option_groups
      where id = v_item.option_group_id and flight_item_id is not null) then
    raise exception 'Flights and airport rides have no backups' using errcode = '23514';
  end if;
  if v_item.option_group_id is not null then
    return v_item.option_group_id;
  end if;
  insert into public.option_groups (trip_id, title, day, start_time)
    values (v_item.trip_id, left(v_item.title, 120), v_item.day, v_item.start_time)
    returning id into v_id;
  update public.items set option_group_id = v_id where id = p_item;
  update public.option_groups set chosen_item_id = p_item where id = v_id;
  return v_id;
end $$;

-- Puts a backup on the itinerary in place of the event it backs up, which then
-- waits as a backup itself. Swapping again undoes it. Bookings, files, costs and
-- the way there stay with their own item, and nothing is cancelled.
create function public.swap_backup(p_item uuid) returns void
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
    plan = 'A'
    where id = p_item;
  -- Its times stay on it, for the way back.
  update public.items set day = null where id = v_out.id;
  update public.option_groups set chosen_item_id = p_item,
    day = coalesce(v_out.day, day), start_time = case when v_out.day is null then start_time else v_out.start_time end
    where id = v_group.id;
end $$;

-- If the event is deleted, its backups still know which day they were for.
create function private.follow_event() returns trigger
language plpgsql set search_path = '' as $$
begin
  update public.option_groups set day = new.day, start_time = new.start_time
    where id = new.option_group_id and chosen_item_id = new.id and flight_item_id is null;
  return null;
end $$;
create trigger follow_event after update of day, start_time on public.items
  for each row when (new.day is not null and new.option_group_id is not null
    and (new.day, new.start_time) is distinct from (old.day, old.start_time))
  execute function private.follow_event();

revoke execute on function public.backup_group(uuid), public.swap_backup(uuid),
  private.follow_event() from public, anon, authenticated;
grant execute on function public.backup_group(uuid), public.swap_backup(uuid) to authenticated;
