-- The other end of an airport ride, when it isn't that day's stay: a place someone picked.
-- Empty means the stay. The rules for who can read and change option_groups cover it.
alter table public.option_groups
  add column place_title text check (char_length(place_title) between 1 and 200),
  add column place_address text check (char_length(place_address) <= 300),
  add column place_lat double precision check (place_lat between -90 and 90),
  add column place_lng double precision check (place_lng between -180 and 180),
  add constraint option_groups_place_check check (
    (place_lat is null) = (place_lng is null)
    -- Only for rides, and only with somewhere a map can find.
    and (place_title is null) = (place_address is null and place_lat is null)
    and (place_title is null or flight_item_id is not null));
