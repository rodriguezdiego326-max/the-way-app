-- Disposable proposal. Replace only existing private service procedures.
-- CREATE OR REPLACE preserves their existing execution permissions.
do $preflight$ begin
 if to_regprocedure('billing_candidate.reserve_session_ask(uuid,uuid,boolean,boolean)') is null
 or to_regprocedure('billing_candidate.session_ask_allowance(uuid,uuid,boolean)') is null
 then raise exception 'missing session procedures'; end if;
end $preflight$;
-- Candidate only. Apply after session.sql, usage-family-api.sql and the personal
-- grant resolver. The trusted handler validates the bearer before reading AAL.
-- This procedure is the only reservation entry point for the release service.
create or replace function billing_candidate.reserve_session_ask(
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

 -- Keep the profile until this short reservation commits. If closure
 -- wins, deny the still-live login while Auth deletion is pending.
 perform 1 from public.profiles where id=p_account for key share;
 if not found then return 'unavailable'; end if;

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

-- Optional read model. Install after ask-session.sql on an isolated candidate.
-- Reads the same per-account UTC row used by reserve_ask, never reserves a use.
create or replace function billing_candidate.session_ask_allowance(p_account uuid,p_session uuid,p_aal2 boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 today date:=(statement_timestamp() at time zone 'UTC')::date;
 paid text;
 tier text;
 caps jsonb;
 cap integer;
 consumed integer;
begin
 if billing_candidate.release_enabled() is not true or p_aal2 is null or
    billing_candidate.check_active_session(p_account,p_session) is not true then return null; end if;
 if not exists(select 1 from public.profiles where id=p_account) then return null; end if;
 -- The customer offer does not describe owner or complimentary allowances.
 if (p_aal2 and exists(select 1 from private.app_admins where profile_id=p_account
     and role='APP_OWNER' and active)) or
    public.resolve_complimentary_access(p_account,null,'subscription') is not false then return null; end if;
 paid:=billing_candidate.resolve_purchaser(p_account);
 tier:=paid;
 if paid='free' and billing_candidate.resolve_shared_family(p_account) is not null then
   tier:='personal_plus';
 end if;
 caps:=billing_candidate.checkout_ask_limits();
 cap:=(caps->>tier)::integer;
 if cap is null then return null; end if;
 select used into consumed from billing_candidate.daily_usage
 where account_id=p_account and day_utc=today and feature='ask';
 return jsonb_build_object('plan',paid,'tier',tier,'caps',caps,'day',today,
   'remaining',greatest(0,cap-coalesce(consumed,0)));
end;
$$;
