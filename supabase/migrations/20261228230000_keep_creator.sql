-- Every event's popup now says who added it, so nobody can change that afterwards, not even an editor.
-- Only the app's own role is held to it: deleting an account still empties the column.
create function private.keep_creator() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.created_by := old.created_by;
  end if;
  return new;
end $$;
create trigger keep_creator before update of created_by on public.items
  for each row execute function private.keep_creator();
revoke execute on function private.keep_creator() from public, anon, authenticated;
