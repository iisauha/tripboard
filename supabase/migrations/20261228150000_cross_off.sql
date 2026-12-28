-- Which rows of an event are crossed off, since one event can have several: a stay has dropping bags,
-- checking in and checking out. The rules for who can read and change items cover it.
alter table public.items
  add column crossed text[] not null default '{}',
  add constraint items_crossed_check check (crossed <@ array['event', 'way', 'bags', 'checkout', 'land', 'layover'] and cardinality(crossed) <= 6);
