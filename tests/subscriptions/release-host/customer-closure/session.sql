-- Release candidate only. Install in a single transaction with the reviewed
-- deletion procedure. Do not switch an existing deployment to this piecemeal.
-- This entry point is exclusively for the service after Auth verifies the JWT.
create function public.delete_account_for_session_v1(
  p_user_id uuid, p_session uuid, p_app_version text
) returns boolean
language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $body$
declare
  deadline timestamptz;
begin
  -- Serialize against login removal. A sign-out that wins the lock must
  -- prevent the data commit, even if getUser has already returned.
  perform 1 from auth.users u where u.id = p_user_id
    and u.deleted_at is null and (u.banned_until is null or u.banned_until <= clock_timestamp())
    for share;
  if not found then return false; end if;
  select s.not_after into deadline from auth.sessions s
    where s.id = p_session and s.user_id = p_user_id for share;
  if not found or (deadline is not null and deadline <= clock_timestamp()) then
    return false;
  end if;
  perform public.delete_account_data(p_user_id, p_app_version);
  return true;
end;
$body$;
revoke all on function public.delete_account_for_session_v1(uuid,uuid,text)
  from public, anon, authenticated, service_role;
grant execute on function public.delete_account_for_session_v1(uuid,uuid,text) to service_role;
revoke all on function public.delete_account_data(uuid,text) from public, anon, authenticated, service_role;
