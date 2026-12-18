-- Optional read model. Install after ask-session.sql on an isolated candidate.
-- Reads the same per-account UTC row used by reserve_ask, never reserves a use.
create function billing_candidate.session_ask_allowance(p_account uuid,p_session uuid,p_aal2 boolean)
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
create function public.billing_session_ask_allowance(p_account uuid,p_session uuid,p_aal2 boolean)
returns jsonb language sql stable security invoker set search_path='' as $$
 select billing_candidate.session_ask_allowance(p_account,p_session,p_aal2)
$$;
revoke all on function billing_candidate.session_ask_allowance(uuid,uuid,boolean),
 public.billing_session_ask_allowance(uuid,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function billing_candidate.session_ask_allowance(uuid,uuid,boolean),
 public.billing_session_ask_allowance(uuid,uuid,boolean) to service_role;
