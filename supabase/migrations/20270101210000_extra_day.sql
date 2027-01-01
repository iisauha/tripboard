-- The day an extra is for. An extra is an idea that is not on the itinerary, so its own day stays
-- empty. Empty here too means it is for any day, as every extra saved before this is.
alter table public.items add column extra_day date;
