-- Flight lookup: saved results and a usage count, so the free plan is never exceeded.
-- Only the flight-lookup Edge Function reaches these tables. The browser cannot.

alter table public.flights
  add column expected_departs_at timestamptz,
  add column expected_arrives_at timestamptz;

create table public.flight_lookups (
  flight_number text not null check (flight_number ~ '^[A-Z0-9]{2,3}[0-9]{1,4}[A-Z]?$'),
  flight_date date not null,
  results jsonb not null check (jsonb_typeof(results) = 'array'),
  fetched_at timestamptz not null default now(),
  primary key (flight_number, flight_date)
);

create table public.flight_lookup_calls (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete set null,
  called_at timestamptz not null default now()
);
create index on public.flight_lookup_calls (called_at);
create index on public.flight_lookup_calls (user_id);

alter table public.flight_lookups enable row level security;
alter table public.flight_lookup_calls enable row level security;
revoke all on public.flight_lookups, public.flight_lookup_calls from public, anon, authenticated;
grant all on public.flight_lookups, public.flight_lookup_calls to service_role;

-- Decides what happens to a request: denied, cached, limit or go. "go" uses up one call.
create function public.begin_flight_lookup(p_user uuid, p_trip uuid, p_number text, p_date date)
returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_saved public.flight_lookups;
  v_keep interval;
begin
  if not exists (
    select 1 from public.trip_members
    where trip_id = p_trip and user_id = p_user and role in ('owner', 'editor')
  ) then
    return jsonb_build_object('state', 'denied');
  end if;

  -- One at a time, so parallel requests cannot slip past the limits.
  perform pg_advisory_xact_lock(hashtext('flight_lookup'));
  -- The provider allows saved copies for 7 days at most.
  delete from public.flight_lookups where fetched_at < now() - interval '7 days';
  delete from public.flight_lookup_calls where called_at < now() - interval '32 days';

  select * into v_saved from public.flight_lookups
  where flight_number = p_number and flight_date = p_date;
  if found then
    v_keep := case
      when p_date between current_date - 1 and current_date + 2 then interval '30 minutes'
      when v_saved.results = '[]'::jsonb then interval '1 day'
      else interval '3 days' end;
    if v_saved.fetched_at > now() - v_keep then
      return jsonb_build_object('state', 'cached', 'results', v_saved.results,
        'fetched_at', v_saved.fetched_at);
    end if;
  end if;

  -- The free plan covers 200 lookups a month. Stop short of that.
  if (select count(*) from public.flight_lookup_calls) >= 180
    or (select count(*) from public.flight_lookup_calls
        where user_id = p_user and called_at > now() - interval '1 day') >= 15 then
    return jsonb_build_object('state', 'limit');
  end if;
  insert into public.flight_lookup_calls (user_id) values (p_user);
  return jsonb_build_object('state', 'go');
end $$;

create function public.save_flight_lookup(p_number text, p_date date, p_results jsonb)
returns void
language sql set search_path = '' as $$
  insert into public.flight_lookups (flight_number, flight_date, results)
  values (p_number, p_date, p_results)
  on conflict (flight_number, flight_date)
  do update set results = excluded.results, fetched_at = now();
$$;

revoke execute on function public.begin_flight_lookup(uuid, uuid, text, date),
  public.save_flight_lookup(text, date, jsonb) from public, anon, authenticated;
grant execute on function public.begin_flight_lookup(uuid, uuid, text, date),
  public.save_flight_lookup(text, date, jsonb) to service_role;
