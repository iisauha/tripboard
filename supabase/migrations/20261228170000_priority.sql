-- Whether an event can be skipped: 'must', 'optional', or empty when nobody said. It says nothing
-- about its time, which can still move. The rules for who can read and change items cover it.
alter table public.items
  add column priority text,
  add constraint items_priority_check check (priority in ('must', 'optional'));

-- The older tick for the same thing, which no screen sets any more.
update public.items set priority = 'optional' where optional;
