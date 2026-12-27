-- 1. Booking codes, seats and booking notes are stored encrypted.
-- 2. New accounts are refused once the limit is reached.

-- ------------------------------------------------------ booking encryption
create extension if not exists pgcrypto with schema extensions;
do $$ begin
  if to_regclass('vault.decrypted_secrets') is null then
    create extension if not exists supabase_vault cascade;
  end if;
  -- The key is random, made here, and never appears in this repository.
  -- Vault keeps it encrypted with a root key held outside the database.
  if not exists (select 1 from vault.decrypted_secrets where name = 'booking_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'),
      'booking_key', 'Encrypts reservations.sealed. Losing it loses every booking code.');
  end if;
end $$;

create function private.booking_key() returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_key text;
begin
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'booking_key';
  if v_key is null then raise exception 'The booking key is missing' using errcode = 'P0001'; end if;
  return v_key;
end $$;

create function private.seal(p_details jsonb) returns bytea
language plpgsql volatile security definer set search_path = '' as $$
begin
  return extensions.pgp_sym_encrypt(p_details::text, private.booking_key(), 'cipher-algo=aes256');
end $$;

-- A damaged row reads as empty, so it cannot block the rest of the trip.
create function private.unseal(p_sealed bytea) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_key text := private.booking_key();
begin
  return extensions.pgp_sym_decrypt(p_sealed, v_key)::jsonb;
exception when others then
  return null;
end $$;

alter table public.reservations add column sealed bytea check (octet_length(sealed) <= 16000);
update public.reservations set sealed = private.seal(jsonb_build_object(
  'confirmation_code', confirmation_code, 'seat', seat, 'notes', notes));
alter table public.reservations
  drop column confirmation_code, drop column seat, drop column notes;

-- Both run as the caller, so row-level security decides which rows they reach.
create function public.trip_reservations(p_trip uuid)
returns table (id uuid, item_id uuid, traveler_id uuid, visibility public.visibility,
  provider text, confirmation_code text, seat text, notes text, updated_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select r.id, r.item_id, r.traveler_id, r.visibility, r.provider,
    d.v ->> 'confirmation_code', d.v ->> 'seat', d.v ->> 'notes', r.updated_at
  from public.reservations r
  cross join lateral (select private.unseal(r.sealed) as v offset 0) d
  where r.trip_id = p_trip
  order by r.created_at
$$;

create function public.save_reservation(
  p_trip uuid, p_item uuid, p_traveler uuid, p_visibility public.visibility,
  p_provider text, p_confirmation_code text, p_seat text, p_notes text, p_id uuid default null)
returns uuid
language plpgsql volatile security invoker set search_path = '' as $$
declare
  v_id uuid;
  v_sealed bytea;
begin
  if char_length(p_confirmation_code) > 60 or char_length(p_seat) > 20 or char_length(p_notes) > 2000 then
    raise exception 'A booking detail is too long' using errcode = '23514';
  end if;
  v_sealed := private.seal(jsonb_build_object(
    'confirmation_code', p_confirmation_code, 'seat', p_seat, 'notes', p_notes));
  if p_id is null then
    -- Made here because RETURNING would also need read access.
    v_id := gen_random_uuid();
    insert into public.reservations (id, trip_id, item_id, traveler_id, visibility, provider, sealed)
    values (v_id, p_trip, p_item, p_traveler, p_visibility, p_provider, v_sealed);
  else
    update public.reservations
    set item_id = p_item, traveler_id = p_traveler, visibility = p_visibility,
      provider = p_provider, sealed = v_sealed
    where id = p_id and trip_id = p_trip returning id into v_id;
    if v_id is null then
      raise exception 'You cannot change this booking' using errcode = '42501';
    end if;
  end if;
  return v_id;
end $$;

-- ----------------------------------------------------------- account limit
create table private.settings (
  only_row boolean primary key default true check (only_row),
  max_accounts integer not null check (max_accounts >= 0)
);
insert into private.settings (max_accounts) values (2);
alter table private.settings enable row level security;
revoke all on private.settings from public, anon, authenticated;

-- Runs inside the sign-up itself, so it holds whatever the dashboard says.
-- To let someone else in: update private.settings set max_accounts = 3;
create function private.limit_accounts() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_max integer;
begin
  if new.raw_app_meta_data ->> 'provider' is distinct from 'google' then
    raise exception 'Accounts are created with Google only' using errcode = '42501';
  end if;
  -- The lock stops two people taking the last place at once.
  select max_accounts into v_max from private.settings for update;
  if v_max is null or (select count(*) from auth.users) >= v_max then
    raise exception 'Tripboard is not taking new accounts' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger limit_accounts before insert on auth.users
  for each row execute function private.limit_accounts();

-- ------------------------------------------------------------- permissions
revoke execute on function private.booking_key(), private.seal(jsonb), private.unseal(bytea),
  private.limit_accounts(),
  public.trip_reservations(uuid),
  public.save_reservation(uuid, uuid, uuid, public.visibility, text, text, text, text, uuid)
  from public, anon, authenticated;
grant execute on function private.seal(jsonb), private.unseal(bytea),
  public.trip_reservations(uuid),
  public.save_reservation(uuid, uuid, uuid, public.visibility, text, text, text, text, uuid)
  to authenticated;
