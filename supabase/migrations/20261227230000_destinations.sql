-- Destinations: each place on a trip can carry a photo that suits it.
-- Access rules are unchanged: members read trip_cities, editors write it.

-- The app fills in the time zone when it is sure. Unknown is better than a wrong clock.
alter table public.trip_cities alter column time_zone drop not null;

-- Only the address and the credit are stored. The photo stays on Wikimedia, and the
-- address checks keep an editor from pointing everyone's phone at some other server.
alter table public.trip_cities
  add column photo_url text check (char_length(photo_url) <= 1000
    and photo_url ~ '^https://(thumb|upload)\.wikimedia\.org/wikipedia/commons/[^[:space:]"''<>\\]+$'),
  add column photo_page text check (char_length(photo_page) <= 1000
    and photo_page ~ '^https://commons\.wikimedia\.org/wiki/[^[:space:]"''<>\\]+$'),
  add column photo_credit text check (char_length(photo_credit) between 1 and 300),
  add constraint photo_has_credit check (num_nulls(photo_url, photo_page, photo_credit) in (0, 3));
