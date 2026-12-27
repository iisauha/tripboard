-- Trip tools: voting on options, split costs and budget, lists, documents.
-- Every table has row-level security. Signed-out users get nothing.

-- ---------------------------------------------------------------- voting
-- The time slot the options compete for. Options wait in the ideas list and
-- the chosen one moves onto this day.
alter table public.option_groups
  add column day date,
  add column start_time time;

create table public.option_votes (
  trip_id uuid not null,
  item_id uuid not null,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (item_id, user_id),
  foreign key (trip_id, item_id) references public.items (trip_id, id) on delete cascade
);
create index on public.option_votes (trip_id);
create index on public.option_votes (user_id);

-- Runs with the caller's own rights, so the access rules on both tables apply.
create function public.choose_option(p_group uuid, p_item uuid) returns void
language plpgsql set search_path = '' as $$
declare
  v_group public.option_groups;
begin
  select * into v_group from public.option_groups where id = p_group for update;
  if not found or not private.can_edit(v_group.trip_id) then
    raise exception 'Only an editor can choose' using errcode = '42501';
  end if;
  if p_item is not null and not exists (
    select 1 from public.items where id = p_item and option_group_id = p_group
  ) then
    raise exception 'That is not one of the options' using errcode = '23514';
  end if;
  update public.items set day = null, start_time = null
    where option_group_id = p_group and id = v_group.chosen_item_id
      and id is distinct from p_item;
  update public.items set day = v_group.day, start_time = v_group.start_time
    where id = p_item and v_group.day is not null;
  update public.option_groups set chosen_item_id = p_item where id = p_group;
end $$;

-- ----------------------------------------------------------------- costs
create table public.trip_budgets (
  trip_id uuid primary key references public.trips (id) on delete cascade,
  amount numeric(12, 2) not null check (amount > 0)   -- in the trip's home currency
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  item_id uuid,
  title text not null check (char_length(title) between 1 and 200),
  -- 'payment' is one traveler paying another back. It is not spending.
  category text not null check (category in
    ('flight', 'lodging', 'food', 'activity', 'transport', 'shopping', 'other', 'payment')),
  amount numeric(12, 2) not null check (amount > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  -- What one unit of `currency` was worth in the trip's home currency.
  home_rate numeric(16, 8) not null check (home_rate > 0),
  spent_on date not null,
  paid_by uuid references public.profiles (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (trip_id, id),
  foreign key (trip_id, item_id) references public.items (trip_id, id)
    on delete set null (item_id)
);
create index on public.expenses (trip_id, spent_on);
create index on public.expenses (trip_id, item_id);
create index on public.expenses (paid_by);

create table public.expense_shares (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null,
  expense_id uuid not null,
  user_id uuid references public.profiles (id) on delete set null,
  amount numeric(12, 2) not null check (amount >= 0),
  unique (expense_id, user_id),
  foreign key (trip_id, expense_id) references public.expenses (trip_id, id) on delete cascade
);
create index on public.expense_shares (trip_id, expense_id);
create index on public.expense_shares (user_id);

-- The only way to write an expense, so its shares always add up to its amount.
-- p_shares looks like {"<user id>": 12.50, "<user id>": 12.50}.
create function public.save_expense(
  p_trip uuid, p_id uuid, p_title text, p_category text, p_amount numeric, p_currency text,
  p_home_rate numeric, p_spent_on date, p_paid_by uuid, p_item uuid, p_shares jsonb
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not private.can_edit(p_trip) then
    raise exception 'Only an editor can change expenses' using errcode = '42501';
  end if;
  if p_shares is null or jsonb_typeof(p_shares) <> 'object' or p_paid_by is null then
    raise exception 'Say who paid and who shares it' using errcode = '23514';
  end if;
  -- Everyone named must be on the trip, or already on this expense from before they left.
  if exists (
    select 1 from (select p_paid_by as who union select k::uuid from jsonb_object_keys(p_shares) k) named
    where private.role_in(p_trip, who) is null
      and not exists (select 1 from public.expenses e
        where e.id = p_id and e.trip_id = p_trip and e.paid_by = who)
      and not exists (select 1 from public.expense_shares s
        where s.expense_id = p_id and s.trip_id = p_trip and s.user_id = who)
  ) then
    raise exception 'Someone named is not on this trip' using errcode = '23514';
  end if;
  if (select coalesce(sum(value::numeric(12, 2)), 0) from jsonb_each_text(p_shares))
     is distinct from p_amount::numeric(12, 2) then
    raise exception 'The shares must add up to the amount' using errcode = '23514';
  end if;

  if p_id is null then
    insert into public.expenses
      (trip_id, item_id, title, category, amount, currency, home_rate, spent_on, paid_by, created_by)
    values (p_trip, p_item, trim(p_title), p_category, p_amount, p_currency, p_home_rate,
      p_spent_on, p_paid_by, auth.uid())
    returning id into v_id;
  else
    update public.expenses set item_id = p_item, title = trim(p_title), category = p_category,
      amount = p_amount, currency = p_currency, home_rate = p_home_rate, spent_on = p_spent_on,
      paid_by = p_paid_by
    where id = p_id and trip_id = p_trip returning id into v_id;
    if v_id is null then
      raise exception 'That expense is not on this trip' using errcode = 'P0002';
    end if;
    delete from public.expense_shares where expense_id = v_id;
  end if;
  insert into public.expense_shares (trip_id, expense_id, user_id, amount)
    select p_trip, v_id, key::uuid, value::numeric(12, 2) from jsonb_each_text(p_shares)
    where value::numeric(12, 2) <> 0;
  return v_id;
end $$;

-- Saved rates point at the home currency, so it is fixed once money is recorded.
create function private.keep_home_currency() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.expenses where trip_id = new.id) then
    raise exception 'The home currency cannot change once expenses exist' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger keep_home_currency before update on public.trips
  for each row when (new.home_currency is distinct from old.home_currency)
  execute function private.keep_home_currency();

-- ----------------------------------------------------------------- lists
create table public.trip_lists (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  visibility public.visibility not null default 'shared',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (trip_id, id)
);

create table public.list_items (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null,
  list_id uuid not null,
  label text not null check (char_length(label) between 1 and 200),
  done boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (trip_id, list_id) references public.trip_lists (trip_id, id) on delete cascade
);
create index on public.list_items (trip_id, list_id);

-- ------------------------------------------------------------- documents
-- Tickets, saved links and short notes. Never passports, cards or passwords.
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  item_id uuid,
  kind text not null check (kind in ('file', 'link', 'note')),
  title text not null check (char_length(title) between 1 and 200),
  visibility public.visibility not null default 'private',
  url text check (url ~* '^https?://' and char_length(url) <= 2000),
  body text check (char_length(body) <= 5000),
  mime_type text check (mime_type in
    ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic')),
  -- Where the file sits in storage. Not something the app can choose.
  path text generated always as (
    case when kind = 'file' then trip_id::text || '/' || id::text end) stored unique,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  check ((kind = 'link') = (url is not null)),
  check ((kind = 'note') = (body is not null)),
  check ((kind = 'file') = (mime_type is not null)),
  foreign key (trip_id, item_id) references public.items (trip_id, id)
    on delete set null (item_id)
);
create index on public.documents (trip_id);
create index on public.documents (trip_id, item_id);

-- Keeps one trip from filling the free plan's 1 GB: 60 files of up to 10 MB.
create function private.limit_files() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.trips where id = new.trip_id for update;
  if (select count(*) from public.documents where trip_id = new.trip_id and kind = 'file') >= 60 then
    raise exception 'This trip already has 60 files' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger limit_files before insert on public.documents
  for each row when (new.kind = 'file') execute function private.limit_files();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('trip-files', 'trip-files', false, 10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic']);

-- -------------------------------------------------------------- triggers
create trigger stamp before update on public.expenses
  for each row execute function private.stamp();
create trigger set_creator before insert on public.trip_lists
  for each row execute function private.set_creator();
create trigger set_creator before insert on public.documents
  for each row execute function private.set_creator();

-- Someone who leaves should not leave private lists, documents or votes behind.
-- A null author means the account itself is being deleted.
create function private.on_member_left_tools() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.option_votes where trip_id = old.trip_id and user_id = old.user_id;
  delete from public.trip_lists where trip_id = old.trip_id and visibility = 'private'
    and (created_by = old.user_id or created_by is null);
  delete from public.documents where trip_id = old.trip_id and visibility = 'private'
    and (created_by = old.user_id or created_by is null);
  return null;
end $$;
create trigger on_member_left_tools after delete on public.trip_members
  for each row execute function private.on_member_left_tools();

-- ----------------------------------------------------------- permissions
-- Shared things follow the trip role. Private things belong to their author,
-- including a viewer's own packing list.
create function private.may_change(p_trip uuid, p_visibility public.visibility, p_author uuid)
returns boolean
language sql stable set search_path = '' as $$
  select case when p_visibility = 'shared' then private.can_edit(p_trip)
    else p_author = (select auth.uid()) and private.is_member(p_trip) end
$$;
create function private.may_read(p_trip uuid, p_visibility public.visibility, p_author uuid)
returns boolean
language sql stable set search_path = '' as $$
  select private.is_member(p_trip)
    and (p_visibility = 'shared' or p_author = (select auth.uid()))
$$;

revoke all on public.option_votes, public.trip_budgets, public.expenses, public.expense_shares,
  public.trip_lists, public.list_items, public.documents from anon, authenticated;
revoke execute on function public.choose_option(uuid, uuid),
  public.save_expense(uuid, uuid, text, text, numeric, text, numeric, date, uuid, uuid, jsonb),
  private.keep_home_currency(), private.limit_files(), private.on_member_left_tools(),
  private.may_change(uuid, public.visibility, uuid), private.may_read(uuid, public.visibility, uuid)
  from public, anon, authenticated;
grant execute on function public.choose_option(uuid, uuid),
  public.save_expense(uuid, uuid, text, text, numeric, text, numeric, date, uuid, uuid, jsonb),
  private.may_change(uuid, public.visibility, uuid), private.may_read(uuid, public.visibility, uuid)
  to authenticated;

grant select, insert, delete on public.option_votes to authenticated;
grant select, insert, delete, update (amount) on public.trip_budgets to authenticated;
grant select, delete on public.expenses to authenticated;
grant select on public.expense_shares to authenticated;
grant select, insert, delete, update (title, visibility) on public.trip_lists to authenticated;
grant select, insert, delete, update (label, done) on public.list_items to authenticated;
grant select, insert, delete, update (title, visibility, item_id, url, body)
  on public.documents to authenticated;
grant all on public.option_votes, public.trip_budgets, public.expenses, public.expense_shares,
  public.trip_lists, public.list_items, public.documents to service_role;

alter table public.option_votes enable row level security;
alter table public.trip_budgets enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_shares enable row level security;
alter table public.trip_lists enable row level security;
alter table public.list_items enable row level security;
alter table public.documents enable row level security;

create policy "members read" on public.option_votes for select to authenticated
  using (private.is_member(trip_id));
create policy "members vote as themselves" on public.option_votes for insert to authenticated
  with check (private.is_member(trip_id) and user_id = (select auth.uid()));
create policy "take back own vote" on public.option_votes for delete to authenticated
  using (private.is_member(trip_id) and user_id = (select auth.uid()));

create policy "members read" on public.trip_budgets for select to authenticated
  using (private.is_member(trip_id));
create policy "editors add" on public.trip_budgets for insert to authenticated
  with check (private.can_edit(trip_id));
create policy "editors change" on public.trip_budgets for update to authenticated
  using (private.can_edit(trip_id)) with check (private.can_edit(trip_id));
create policy "editors remove" on public.trip_budgets for delete to authenticated
  using (private.can_edit(trip_id));

create policy "members read" on public.expenses for select to authenticated
  using (private.is_member(trip_id));
create policy "editors remove" on public.expenses for delete to authenticated
  using (private.can_edit(trip_id));
create policy "members read" on public.expense_shares for select to authenticated
  using (private.is_member(trip_id));

create policy "read shared or own" on public.trip_lists for select to authenticated
  using (private.may_read(trip_id, visibility, created_by));
create policy "add" on public.trip_lists for insert to authenticated
  with check (private.may_change(trip_id, visibility, created_by));
create policy "change" on public.trip_lists for update to authenticated
  using (private.may_change(trip_id, visibility, created_by))
  with check (private.may_change(trip_id, visibility, created_by));
create policy "remove" on public.trip_lists for delete to authenticated
  using (private.may_change(trip_id, visibility, created_by));

-- An entry follows its list. The inner query is itself limited by the list's rules.
create policy "follow the list" on public.list_items for select to authenticated
  using (exists (select 1 from public.trip_lists l where l.id = list_id));
create policy "add" on public.list_items for insert to authenticated
  with check (exists (select 1 from public.trip_lists l where l.id = list_id
    and private.may_change(l.trip_id, l.visibility, l.created_by)));
create policy "change" on public.list_items for update to authenticated
  using (exists (select 1 from public.trip_lists l where l.id = list_id
    and private.may_change(l.trip_id, l.visibility, l.created_by)));
create policy "remove" on public.list_items for delete to authenticated
  using (exists (select 1 from public.trip_lists l where l.id = list_id
    and private.may_change(l.trip_id, l.visibility, l.created_by)));

create policy "read shared or own" on public.documents for select to authenticated
  using (private.may_read(trip_id, visibility, created_by));
create policy "add" on public.documents for insert to authenticated
  with check (private.may_change(trip_id, visibility, created_by));
create policy "change" on public.documents for update to authenticated
  using (private.may_change(trip_id, visibility, created_by))
  with check (private.may_change(trip_id, visibility, created_by));
create policy "remove" on public.documents for delete to authenticated
  using (private.may_change(trip_id, visibility, created_by));

-- A stored file is reachable only through its documents row, whose own rules
-- limit these inner queries. There is no update policy, so files are never replaced.
create policy "trip files: read" on storage.objects for select to authenticated
  using (bucket_id = 'trip-files'
    and exists (select 1 from public.documents d where d.path = objects.name));
create policy "trip files: upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'trip-files'
    and exists (select 1 from public.documents d
      where d.path = objects.name and d.created_by = (select auth.uid())
        and private.may_change(d.trip_id, d.visibility, d.created_by)));
create policy "trip files: remove" on storage.objects for delete to authenticated
  using (bucket_id = 'trip-files'
    and exists (select 1 from public.documents d
      where d.path = objects.name
        and private.may_change(d.trip_id, d.visibility, d.created_by)));

-- ------------------------------------------------------------- live sync
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.option_votes, public.trip_budgets,
      public.expenses, public.trip_lists, public.list_items, public.documents;
  end if;
end $$;
