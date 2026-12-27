-- Where an item is, for the map and route links. From open map data or a pasted
-- link, never from Google's Places API, whose coordinates may only be kept 30 days.
alter table public.items
  add column lat double precision check (lat between -90 and 90),
  add column lng double precision check (lng between -180 and 180),
  add constraint items_lat_lng_together check ((lat is null) = (lng is null));
