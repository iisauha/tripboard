-- 1. Unused invite links end when anyone leaves, is removed or changes role.
-- 2. The address of a stored file is never used twice.

-- ---------------------------------------------------------------- invites
create function private.end_open_invites() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.trip_invites where trip_id = old.trip_id and used_at is null;
  return null;
end $$;
create trigger end_open_invites after delete on public.trip_members
  for each row execute function private.end_open_invites();
create trigger end_open_invites_on_role after update on public.trip_members
  for each row when (new.role is distinct from old.role)
  execute function private.end_open_invites();

-- ------------------------------------------------------------------ files
-- Bytes can outlive their row, so an address stays retired once its row is gone.
create table private.retired_files (path text primary key);
alter table private.retired_files enable row level security;
revoke all on private.retired_files from public, anon, authenticated;

create function private.retire_file() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.retired_files (path) values (old.path) on conflict do nothing;
  return null;
end $$;
create trigger retire_file after delete on public.documents
  for each row when (old.path is not null) execute function private.retire_file();
create trigger retire_file after delete on public.journal_photos
  for each row execute function private.retire_file();

-- After the insert, so the access rules have already had their say.
create function private.refuse_retired_file() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from private.retired_files where path = new.path) then
    raise exception 'That id was used before' using errcode = '23505';
  end if;
  return null;
end $$;
create trigger refuse_retired_file after insert on public.documents
  for each row when (new.path is not null) execute function private.refuse_retired_file();
create trigger refuse_retired_file after insert on public.journal_photos
  for each row execute function private.refuse_retired_file();

-- Files already stored without a row.
insert into private.retired_files (path)
select o.name from storage.objects o
where o.bucket_id in ('trip-files', 'trip-photos') and o.name is not null
  and not exists (select 1 from public.documents d where d.path = o.name)
  and not exists (select 1 from public.journal_photos p where p.path = o.name)
on conflict do nothing;

revoke execute on function private.end_open_invites(), private.retire_file(),
  private.refuse_retired_file() from public, anon, authenticated;
