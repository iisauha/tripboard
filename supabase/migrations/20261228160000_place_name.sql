-- The place's own name, kept when someone calls the event something else, so maps never look for
-- "Dinner with friends". Empty means the title is the place's name. The rules for who can read
-- and change items cover it.
alter table public.items
  add column place_name text,
  add constraint items_place_name_check check (char_length(place_name) between 1 and 200);
