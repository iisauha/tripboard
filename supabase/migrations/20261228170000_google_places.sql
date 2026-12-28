-- Google place search: an off switch and a count of every request, so Google's free
-- allowance (10,000 of each kind a month) is never used up.
-- Only the google-places Edge Function reaches these tables. The browser cannot.

-- Off until someone turns it on. To stop every Google request at once:
--   update public.google_switch set is_on = false;
create table public.google_switch (
  id boolean primary key default true check (id),
  is_on boolean not null default false
);
insert into public.google_switch default values;

create table public.google_calls (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('suggest', 'place', 'map')),
  user_id uuid references auth.users (id) on delete set null,
  called_at timestamptz not null default now()
);
create index on public.google_calls (kind, called_at);
create index on public.google_calls (user_id);

alter table public.google_switch enable row level security;
alter table public.google_calls enable row level security;
revoke all on public.google_switch, public.google_calls from public, anon, authenticated, service_role;
grant select on public.google_switch to service_role;
grant select, insert, delete on public.google_calls to service_role;

-- Decides what happens to a request: off, denied, limit or go. "go" is counted before
-- Google is asked, so a request that fails still counts.
create function public.begin_google_call(p_user uuid, p_trip uuid, p_kind text)
returns text
language plpgsql set search_path = '' as $$
begin
  if not coalesce((select is_on from public.google_switch), false) then return 'off'; end if;
  -- Searching is for people who can edit. Everyone on the trip can see its map.
  if not exists (
    select 1 from public.trip_members
    where trip_id = p_trip and user_id = p_user and (p_kind <> 'suggest' or role in ('owner', 'editor'))
  ) then
    return 'denied';
  end if;

  -- One at a time, so parallel requests cannot slip past the limits.
  perform pg_advisory_xact_lock(hashtext('google_calls'));
  delete from public.google_calls where called_at < now() - interval '32 days';
  if (select count(*) from public.google_calls where kind = p_kind) >= 6000
    or (select count(*) from public.google_calls
        where kind = p_kind and called_at > now() - interval '1 day') >= 200 then
    return 'limit';
  end if;
  insert into public.google_calls (kind, user_id) values (p_kind, p_user);
  return 'go';
end $$;
revoke execute on function public.begin_google_call(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.begin_google_call(uuid, uuid, text) to service_role;
