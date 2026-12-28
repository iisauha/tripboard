-- When you leave your bags at a stay before you can check in, on the day you arrive.
-- Empty means you don't. The rules for who can read and change items cover it.
alter table public.items
  add column bags_time time,
  add constraint items_bags_time_check check (bags_time is null or kind = 'lodging');
