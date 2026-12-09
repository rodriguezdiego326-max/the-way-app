-- Production session bridge candidate. Requires Supabase auth schema.
-- No caller-supplied session is trusted without prior bearer verification.
create function billing_candidate.check_active_session(p_account uuid,p_session uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.sessions s join auth.users u on u.id=s.user_id
 where s.id=p_session and s.user_id=p_account and (s.not_after is null or s.not_after>statement_timestamp())
 and (u.banned_until is null or u.banned_until<=statement_timestamp()) and u.deleted_at is null)
$$;
revoke all on function billing_candidate.check_active_session(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function billing_candidate.check_active_session(uuid,uuid) to service_role;
create function public.billing_check_active_session(p_account uuid,p_session uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select billing_candidate.check_active_session(p_account,p_session)
$$;
revoke all on function public.billing_check_active_session(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.billing_check_active_session(uuid,uuid) to service_role;
