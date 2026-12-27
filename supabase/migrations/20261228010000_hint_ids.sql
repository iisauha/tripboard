-- Reminders get a random id as their key, like every other table that syncs live.
alter table public.hidden_hints drop constraint hidden_hints_pkey;
alter table public.hidden_hints
  add column id uuid primary key default gen_random_uuid(),
  add constraint hidden_hints_once unique (trip_id, hint);
