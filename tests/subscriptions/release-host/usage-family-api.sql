-- Release candidate; no automatic activation. Quota counts attempts (not tokens).
-- All limits are provisional and require review against measured costs before enabling.
create table billing_candidate.usage_limits (
 plan text primary key check(plan in ('free','personal_plus','family','complimentary','owner')),
 daily_ask integer not null check(daily_ask between 1 and 10000)
);
insert into billing_candidate.usage_limits values ('free',5),('personal_plus',50),('family',50),('complimentary',50),('owner',200);
create table billing_candidate.daily_usage (
 account_id uuid not null references auth.users(id) on delete cascade,
 day_utc date not null,
 feature text not null check(feature='ask'),
 used integer not null check(used>0),
 primary key(account_id,day_utc,feature)
);
alter table billing_candidate.usage_limits enable row level security;
alter table billing_candidate.daily_usage enable row level security;
revoke all on billing_candidate.usage_limits,billing_candidate.daily_usage from public,anon,authenticated,service_role;

-- Show only the three public plan limits. No usage or privileged tiers.
create function billing_candidate.checkout_ask_limits()
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_object_agg(plan,daily_ask)
 from billing_candidate.usage_limits
 where plan in ('free','personal_plus','family') and billing_candidate.release_enabled()
 having count(*)=3
$$;
create function public.billing_checkout_ask_limits()
returns jsonb language sql stable security invoker set search_path='' as $$
 select billing_candidate.checkout_ask_limits()
$$;
revoke all on function billing_candidate.checkout_ask_limits(),public.billing_checkout_ask_limits() from public,anon,authenticated,service_role;
grant execute on function billing_candidate.checkout_ask_limits(),public.billing_checkout_ask_limits() to service_role;

-- Only the trusted authenticated service passes the verified preview flags.
-- No client can set its plan, date, usage counter or quota.
create function billing_candidate.reserve_ask(p_account uuid,p_owner boolean,p_complimentary boolean,p_advanced boolean)
returns text language plpgsql security definer set search_path='' as $$
declare v_plan text; cap integer; today date:=(clock_timestamp() at time zone 'UTC')::date; n integer;
begin
 if not billing_candidate.release_enabled() then return 'disabled'; end if;
 if p_account is null or p_owner is null or p_complimentary is null or p_advanced is null
 or not exists(select 1 from auth.users u where u.id=p_account and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())) then return 'unavailable'; end if;
 v_plan:=billing_candidate.resolve_purchaser(p_account);
 if p_owner then v_plan:='owner';
 elsif p_complimentary then v_plan:='complimentary';
 elsif v_plan='free' and billing_candidate.resolve_shared_family(p_account) is not null then v_plan:='personal_plus'; end if;
 if p_advanced and v_plan='free' then return 'upgrade_required'; end if;
 select l.daily_ask into cap from billing_candidate.usage_limits l where l.plan=v_plan;
 if cap is null then return 'unavailable'; end if;
 insert into billing_candidate.daily_usage as d(account_id,day_utc,feature,used)
 values(p_account,today,'ask',1)
 on conflict(account_id,day_utc,feature) do update set used=d.used+1 where d.used<cap
 returning used into n;
 if not found then return 'limit_reached'; end if;
 return 'allowed';
end; $$;
revoke all on function billing_candidate.reserve_ask(uuid,boolean,boolean,boolean) from public,anon,authenticated,service_role;
grant execute on function billing_candidate.reserve_ask(uuid,boolean,boolean,boolean) to service_role;
create function public.billing_reserve_ask(p_account uuid,p_owner boolean,p_complimentary boolean,p_advanced boolean)
returns text language sql security invoker set search_path='' as $$ select billing_candidate.reserve_ask(p_account,p_owner,p_complimentary,p_advanced) $$;
revoke all on function public.billing_reserve_ask(uuid,boolean,boolean,boolean) from public,anon,authenticated,service_role;
grant execute on function public.billing_reserve_ask(uuid,boolean,boolean,boolean) to service_role;

-- Authenticated family API uses a server-validated actor, never client actor IDs.
create function public.billing_invite_family_seat(p_actor uuid,p_family uuid,p_recipient uuid)
returns uuid language sql security invoker set search_path='' as $$ select billing_candidate.invite_family_seat(p_actor,p_family,p_recipient) $$;
create function public.billing_accept_family_seat(p_actor uuid,p_invitation uuid)
returns boolean language sql security invoker set search_path='' as $$ select billing_candidate.accept_family_seat(p_actor,p_invitation) $$;
create function public.billing_revoke_family_seat(p_actor uuid,p_invitation uuid)
returns boolean language sql security invoker set search_path='' as $$ select billing_candidate.revoke_family_seat(p_actor,p_invitation) $$;
create function billing_candidate.list_my_family_seats(p_actor uuid)
returns table(invitation_id uuid,family_id uuid,purchaser_id uuid,recipient_id uuid,state text,expires_at timestamptz)
language sql stable security definer set search_path='' as $$
 select s.invitation_id,s.family_id,s.purchaser_id,s.recipient_id,s.state,s.expires_at
 from billing_candidate.family_seats s where (s.purchaser_id=p_actor or s.recipient_id=p_actor)
 and (s.state='accepted' or (s.state='pending' and s.expires_at>statement_timestamp()))
 order by s.created_at desc limit 10
$$;
revoke all on function billing_candidate.list_my_family_seats(uuid) from public,anon,authenticated,service_role;
grant execute on function billing_candidate.list_my_family_seats(uuid) to service_role;
create function public.billing_list_family_seats(p_actor uuid)
returns table(invitation_id uuid,family_id uuid,purchaser_id uuid,recipient_id uuid,state text,expires_at timestamptz)
language sql stable security invoker set search_path='' as $$ select * from billing_candidate.list_my_family_seats(p_actor) $$;
revoke all on function public.billing_invite_family_seat(uuid,uuid,uuid),public.billing_accept_family_seat(uuid,uuid),public.billing_revoke_family_seat(uuid,uuid),public.billing_list_family_seats(uuid) from public,anon,authenticated,service_role;
grant execute on function public.billing_invite_family_seat(uuid,uuid,uuid),public.billing_accept_family_seat(uuid,uuid),public.billing_revoke_family_seat(uuid,uuid),public.billing_list_family_seats(uuid) to service_role;
