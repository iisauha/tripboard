-- Whether an event keeps its time when the day runs late or early, such as a dinner reservation.
-- Empty means nobody said, and the app goes by what kind of event it is. The rules for who can
-- read and change items cover it.
alter table public.items add column time_fixed boolean;

-- The same as before, and it can also save that mark. Left out, the mark stays as it is.
create or replace function public.reorder_day(p_trip uuid, p_day date, p_changes jsonb)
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
      travel_minutes = c.travel_minutes, travel_note = c.travel_note, time_fixed = coalesce(c.time_fixed, i.time_fixed)
    from jsonb_to_recordset(p_changes) as c(id uuid, seen timestamptz, start_time time, end_time time,
      position double precision, travel_minutes integer, travel_note text, time_fixed boolean)
    where i.id = c.id and i.trip_id = p_trip and i.day = p_day and i.updated_at = c.seen
    returning i.id, i.updated_at;
  get diagnostics v_done = row_count;
  if v_done <> v_wanted then
    -- Not 40001: the API would keep retrying it.
    raise exception 'Someone changed this day' using errcode = 'P0001';
  end if;
end $$;
