-- Layer over ask-profile.sql only in the combined disposable service.
-- Preserve its balance reader, signatures and existing execution grants.
do $preflight$ begin
 if to_regprocedure('billing_candidate.reserve_session_ask(uuid,uuid,boolean,boolean)') is null
 or to_regclass('account_closure.pending_auth') is null
 then raise exception 'combined closure fixture required'; end if;
end $preflight$;
create or replace function billing_candidate.reserve_session_ask(
 p_account uuid, p_session uuid, p_aal2 boolean, p_advanced boolean
) returns text language plpgsql security definer set search_path='' set lock_timeout='3s' as $$
declare
 entitled_owner boolean;
 personal_grant boolean;
begin
 if not billing_candidate.release_enabled() then return 'disabled'; end if;
 if p_aal2 is null or p_advanced is null or
    billing_candidate.check_active_session(p_account,p_session) is not true then
   return 'unavailable';
 end if;

 -- Use the same first lock as closure. A recipient's advanced request
 -- must also wait for a purchaser who is leaving the household.
 perform 1 from auth.users u where u.id=p_account or u.id in
   (select s.purchaser_id from billing_candidate.family_seats s
    where s.recipient_id=p_account and s.state='accepted')
 order by u.id for share;
 if billing_candidate.check_active_session(p_account,p_session) is not true
   or not exists(select 1 from auth.sessions s where s.user_id=p_account and s.id=p_session
      and (s.not_after is null or s.not_after>clock_timestamp()) for share)
 then return 'unavailable'; end if;
 -- Keep the profile until this short reservation commits. If closure
 -- wins, deny the still-live login while Auth deletion is pending.
 perform 1 from public.profiles where id=p_account for key share;
 if not found then return 'unavailable'; end if;

 -- Wait out a simultaneous removal, then resolve the effective tier
 -- from the committed seat state before touching the daily count.
 perform 1 from billing_candidate.family_seats s
 where s.recipient_id=p_account and s.state='accepted' for share;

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

