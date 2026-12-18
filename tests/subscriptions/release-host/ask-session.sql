-- Candidate only. Apply after session.sql, usage-family-api.sql and the personal
-- grant resolver. The trusted handler validates the bearer before reading AAL.
-- This procedure is the only reservation entry point for the release service.
create function billing_candidate.reserve_session_ask(
 p_account uuid, p_session uuid, p_aal2 boolean, p_advanced boolean
) returns text language plpgsql security definer set search_path='' as $$
declare
 entitled_owner boolean;
 personal_grant boolean;
begin
 if not billing_candidate.release_enabled() then return 'disabled'; end if;
 if p_aal2 is null or p_advanced is null or
    billing_candidate.check_active_session(p_account,p_session) is not true then
   return 'unavailable';
 end if;

 -- Role discovery is allowed before MFA. Only a verified second factor
 -- together with current owner authority permits the owner allowance.
 select p_aal2 and exists (
   select 1 from private.app_admins
   where profile_id=p_account and role='APP_OWNER' and active
 ) into entitled_owner;
 personal_grant:=public.resolve_complimentary_access(p_account,null,'subscription');
 if personal_grant is null then return 'unavailable'; end if;
 return billing_candidate.reserve_ask(p_account,entitled_owner,personal_grant,p_advanced);
end;
$$;
create function public.billing_reserve_session_ask(
 p_account uuid, p_session uuid, p_aal2 boolean, p_advanced boolean
) returns text language sql security invoker set search_path='' as $$
 select billing_candidate.reserve_session_ask(p_account,p_session,p_aal2,p_advanced)
$$;
revoke all on function billing_candidate.reserve_session_ask(uuid,uuid,boolean,boolean),
 public.billing_reserve_session_ask(uuid,uuid,boolean,boolean) from public,anon,authenticated,service_role;
grant execute on function billing_candidate.reserve_session_ask(uuid,uuid,boolean,boolean),
 public.billing_reserve_session_ask(uuid,uuid,boolean,boolean) to service_role;

-- Retain the internal counter for the definer, close both flag-based paths.
revoke all on function billing_candidate.reserve_ask(uuid,boolean,boolean,boolean),
 public.billing_reserve_ask(uuid,boolean,boolean,boolean) from public,anon,authenticated,service_role;
