-- A way to get somewhere, such as "Walk back to the hotel", follows an event. It stays right
-- behind that event when its time changes. Empty means it keeps its own place in the day.
-- The rules for who can read and change items cover it.
alter table public.items
  add column after_item_id uuid,
  add constraint items_after_itself check (after_item_id <> id),
  -- With the trip in the key, it can't point at another trip's event.
  add constraint items_after_fkey foreign key (trip_id, after_item_id) references public.items (trip_id, id)
    on delete set null (after_item_id);
create index on public.items (trip_id, after_item_id);
