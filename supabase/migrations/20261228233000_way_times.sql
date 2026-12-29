-- What someone set for the way to each row of an event: how long it takes from the row before it,
-- and how to go where travel_mode can't say it, since a stay has several rows in a day.
-- {"event" | "bags" | "checkout": {"from": row key, "minutes": 25, "mode": "taxi"}}
-- It is part of the event, so the rules for who can see and change items cover it.
alter table public.items
  add column ways jsonb not null default '{}',
  add constraint items_ways_check check (jsonb_typeof(ways) = 'object' and ways - array['event', 'bags', 'checkout'] = '{}' and length(ways::text) <= 1000);
