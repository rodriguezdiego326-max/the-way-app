begin;
set local lock_timeout='1s';
set local statement_timeout='15s';
set local idle_in_transaction_session_timeout='20s';
set local search_path=pg_catalog;
do $preflight$
begin
 if (select encode(sha256(convert_to(string_agg(c.relname||':'||c.oid::text,',' order by c.relname),'UTF8')),'hex') from pg_class c where c.relnamespace='billing_candidate'::regnamespace and c.relname in ('customer_sandbox_receipts','sandbox_family_grace','customer_sandbox_window','staging_family_apple_sandbox_events','observations','grace_evidence','refresh_jobs') and c.relkind='r') is distinct from 'd0c74f284cba939f6550d704f41e6ebd78f8096ba4993b58a480188dd6e3f50b' then raise exception 'not expected staging schema'; end if;
 if not pg_try_advisory_xact_lock(724363,12018) then raise exception 'staging trial lock held'; end if;
 if billing_candidate.release_enabled() is not false or exists(select from billing_candidate.customer_sandbox_window)
 or (select enabled from billing_candidate.purchase_binding_config where singleton) is not false
 or (select enabled from billing_candidate.feature_enforcement_config where singleton) is not false
 or (select enabled from billing_candidate.grace_config where singleton) is not false
 or exists(select from billing_candidate.refresh_jobs where state<>'review' or lease_token is not null)
 or exists(select from billing_candidate.notification_inbox where lease_token is not null or (environment='Production' and state='queued')) then raise exception 'staging controls not idle'; end if;
 if to_regprocedure('public.delete_account_data(uuid,text)') is not null or to_regnamespace('account_closure') is not null
 or to_regprocedure('public.my_account_removal_pending_v1()') is not null or to_regprocedure('private.solapath_removal_pending_v1()') is not null then raise exception 'closure namespace occupied'; end if;
 if obj_description('public.account_deletion_audit'::regclass,'pg_class') is distinct from 'SOLAPATH Staging V2 closure storage v1' or exists(select from public.account_deletion_audit)
 or not exists(select from pg_attribute where attrelid='public.account_deletion_audit'::regclass and attname='id' and attidentity='a')
 or exists(select from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname in ('auth','billing_candidate','public') and not(n.nspname='public' and c.relname='family_account_memberships' and t.tgname='billing_retire_membership_seats'))
 then raise exception 'unexpected audit or trigger baseline'; end if;
end $preflight$;
CREATE OR REPLACE FUNCTION public.delete_account_data(p_user_id uuid, p_app_version text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_membership public.family_account_memberships%ROWTYPE;
  v_successor uuid;
BEGIN
IF p_user_id IS NULL THEN
RAISE EXCEPTION 'user id is required';
END IF;

DELETE FROM public.legacy_events WHERE profile_id = p_user_id;
DELETE FROM public.legacy_life_seasons WHERE profile_id = p_user_id;
DELETE FROM public.legacy_letters WHERE profile_id = p_user_id;
DELETE FROM public.legacy_milestones WHERE profile_id = p_user_id;
DELETE FROM public.legacy_testimony WHERE profile_id = p_user_id;
DELETE FROM public.legacy_scripture_refs WHERE profile_id = p_user_id;
DELETE FROM public.legacy_year_reviews WHERE profile_id = p_user_id;
DELETE FROM public.legacy_designated_persons WHERE profile_id = p_user_id;

DELETE FROM public.ask_messages WHERE user_id = p_user_id;
DELETE FROM public.ask_conversations WHERE user_id = p_user_id;
DELETE FROM public.memories WHERE user_id = p_user_id;
DELETE FROM public.prayer_sessions WHERE user_id = p_user_id;
DELETE FROM public.prayer_updates WHERE user_id = p_user_id;
DELETE FROM public.prayers WHERE user_id = p_user_id;
DELETE FROM public.walk_reflections WHERE user_id = p_user_id;
DELETE FROM public.walks WHERE user_id = p_user_id;
DELETE FROM public.daily_checkins WHERE user_id = p_user_id;
DELETE FROM public.ai_usage_log WHERE user_id = p_user_id OR session_id = p_user_id::text;
DELETE FROM public.rate_limit_buckets WHERE identifier = p_user_id::text;
DELETE FROM public.theological_concern_reports WHERE user_id = p_user_id;

DELETE FROM public.bible_notes WHERE user_id = p_user_id;
DELETE FROM public.bible_chapter_notes WHERE user_id = p_user_id;
DELETE FROM public.bible_highlights WHERE user_id = p_user_id;
DELETE FROM public.bible_keyword_marks WHERE user_id = p_user_id;
DELETE FROM public.bible_keywords WHERE user_id = p_user_id;
DELETE FROM public.bible_bookmarks WHERE user_id = p_user_id;
DELETE FROM public.bible_reading_history WHERE user_id = p_user_id;

DELETE FROM public.reach_prayer_updates WHERE user_id = p_user_id;
DELETE FROM public.reach_conversations WHERE user_id = p_user_id;
DELETE FROM public.reach_people WHERE user_id = p_user_id;
DELETE FROM public.prodigal_updates WHERE user_id = p_user_id;
DELETE FROM public.prodigal_journey WHERE user_id = p_user_id;
DELETE FROM public.conversation_practice WHERE user_id = p_user_id;
DELETE FROM public.catechism_progress WHERE user_id = p_user_id AND family_profile_id IS NULL;

DELETE FROM public.sermon_notes WHERE profile_id = p_user_id;
DELETE FROM public.sermons WHERE user_id = p_user_id;
DELETE FROM public.church_admin_claims WHERE profile_id = p_user_id;
DELETE FROM public.church_memberships WHERE profile_id = p_user_id;
UPDATE public.church_profiles SET user_id = NULL, source = 'released' WHERE user_id = p_user_id;

DELETE FROM public.circle_check_ins WHERE user_id = p_user_id OR profile_id = p_user_id;
DELETE FROM public.encouragements WHERE user_id = p_user_id;
DELETE FROM public.prayer_acknowledgements WHERE user_id = p_user_id OR profile_id = p_user_id;
DELETE FROM public.group_discussions WHERE user_id = p_user_id OR profile_id = p_user_id;
DELETE FROM public.shared_reflections WHERE profile_id = p_user_id;
DELETE FROM public.shared_scripture_studies WHERE user_id = p_user_id;
DELETE FROM public.shared_prayers WHERE profile_id = p_user_id;
DELETE FROM public.circle_invitations WHERE invited_by_profile_id = p_user_id;
DELETE FROM public.circle_members WHERE profile_id = p_user_id;
DELETE FROM public.accountability_relationships WHERE profile_id = p_user_id;

SELECT * INTO v_membership FROM public.family_account_memberships WHERE profile_id = p_user_id;
IF FOUND AND v_membership.role = 'OWNER' THEN
  SELECT m.profile_id INTO v_successor
  FROM public.family_account_memberships AS m
  WHERE m.family_profile_id = v_membership.family_profile_id
    AND m.role = 'ADULT'
    AND m.profile_id <> p_user_id
  ORDER BY m.joined_at ASC, m.profile_id ASC
  LIMIT 1;

  IF v_successor IS NULL THEN
    DELETE FROM public.family_profiles WHERE id = v_membership.family_profile_id;
  ELSE
    DELETE FROM public.family_account_memberships WHERE id = v_membership.id;
    UPDATE public.family_account_memberships
    SET role = 'OWNER'
    WHERE family_profile_id = v_membership.family_profile_id AND profile_id = v_successor;
    UPDATE public.family_profiles
    SET profile_id = v_successor, updated_at = now()
    WHERE id = v_membership.family_profile_id;
  END IF;
END IF;

DELETE FROM public.family_account_memberships WHERE profile_id = p_user_id;

DELETE FROM public.life_stages WHERE profile_id = p_user_id;
DELETE FROM public.life_areas WHERE profile_id = p_user_id;
DELETE FROM public.growth_areas WHERE profile_id = p_user_id;
DELETE FROM public.current_studies WHERE profile_id = p_user_id;

DELETE FROM public.notification_preferences WHERE profile_id = p_user_id;
DELETE FROM public.beta_feedback WHERE profile_id = p_user_id;

DELETE FROM public.profiles WHERE id = p_user_id;

INSERT INTO public.account_deletion_audit (event, app_version)
VALUES ('account_deletion', left(coalesce(nullif(trim(p_app_version), ''), 'unknown'), 32));
END;
$function$;
revoke all on function public.delete_account_data(uuid,text) from public,anon,authenticated,service_role;
-- Release candidate only. Install in a single transaction with the reviewed
-- deletion procedure. Do not switch an existing deployment to this piecemeal.
-- This entry point is exclusively for the service after Auth verifies the JWT.
create schema account_closure;
revoke all on schema account_closure from public, anon, authenticated, service_role;
grant usage on schema account_closure to service_role;
-- A second request must not repeat the erasure between data commit
-- and Auth deletion. This is a short lease, never a deletion history.
create table account_closure.in_flight (
  account_id uuid primary key references auth.users(id) on delete cascade,
  attempt uuid not null,
  expires_at timestamptz not null
);
alter table account_closure.in_flight enable row level security;
revoke all on account_closure.in_flight from public, anon, authenticated, service_role;

-- A confirmed data deletion can outlive the retry lease if Auth fails.
-- Keep only the unresolved Auth id. Its removal cascades with the login.
create table account_closure.pending_auth (
  account_id uuid primary key references auth.users(id) on delete cascade
);
alter table account_closure.pending_auth enable row level security;
revoke all on account_closure.pending_auth from public,anon,authenticated,service_role;

-- Check after the write passes caller permissions. A profile creation
-- racing an erasure must serialize on the same identity. A later login
-- with a new UUID remains independent of this one.
create function account_closure.check_new_profile()
returns trigger language plpgsql security definer set search_path='' set lock_timeout='3s' as $guard$
begin
  if tg_op='UPDATE' and old.id=new.id then return null; end if;
  perform 1 from auth.users u where u.id=new.id for key share;
  if exists(select from account_closure.pending_auth p where p.account_id=new.id) then
    raise exception 'account closure pending' using errcode='PT409';
  end if;
  return null;
end;
$guard$;
revoke all on function account_closure.check_new_profile() from public,anon,authenticated,service_role;
create trigger prevent_closed_profile_return after insert or update of id on public.profiles
 for each row execute function account_closure.check_new_profile();

create function account_closure.erase_data(
  p_user_id uuid, p_session uuid, p_app_version text, p_attempt uuid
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
    for update;
  if not found then return false; end if;
  select s.not_after into deadline from auth.sessions s
    where s.id = p_session and s.user_id = p_user_id for share;
  if not found or (deadline is not null and deadline <= clock_timestamp()) then
    return false;
  end if;
  if p_attempt is null then return false; end if;
  insert into account_closure.in_flight as held(account_id,attempt,expires_at)
    values(p_user_id,p_attempt,clock_timestamp()+interval '90 seconds')
    on conflict(account_id) do update set attempt=excluded.attempt, expires_at=excluded.expires_at
    where held.expires_at <= clock_timestamp();
  if not found then
    raise exception 'account closure in progress' using errcode='PT409';
  end if;
  -- Recheck the session deadline after any wait on another writer.
  if deadline is not null and deadline <= clock_timestamp() then
    raise exception 'session ended' using errcode='PT401';
  end if;
  insert into account_closure.pending_auth(account_id) values(p_user_id)
    on conflict(account_id) do nothing;
  perform public.delete_account_data(p_user_id, p_app_version);
  update account_closure.in_flight set expires_at=clock_timestamp()+interval '90 seconds'
    where account_id=p_user_id and attempt=p_attempt;
  return true;
end;
$body$;
revoke all on function account_closure.erase_data(uuid,uuid,text,uuid)
  from public, anon, authenticated, service_role;
grant execute on function account_closure.erase_data(uuid,uuid,text,uuid) to service_role;

-- The exposed route does not inherit the privileges of the function owner.
create function public.delete_account_for_session_v1(
  p_user_id uuid, p_session uuid, p_app_version text, p_attempt uuid
) returns boolean
language sql security invoker set search_path = ''
as $entry$
  select account_closure.erase_data(p_user_id, p_session, p_app_version, p_attempt)
$entry$;
revoke all on function public.delete_account_for_session_v1(uuid,uuid,text,uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.delete_account_for_session_v1(uuid,uuid,text,uuid) to service_role;
revoke all on function public.delete_account_data(uuid,text) from public, anon, authenticated, service_role;

-- Only the service attempt that received a definite Auth failure may
-- release its lease early. An ambiguous network failure relies on expiry.
create function account_closure.release_attempt(p_user_id uuid,p_attempt uuid)
returns void language sql security definer set search_path='' as $body$
  delete from account_closure.in_flight where account_id=p_user_id and attempt=p_attempt
$body$;
revoke all on function account_closure.release_attempt(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function account_closure.release_attempt(uuid,uuid) to service_role;
create function public.release_closure_attempt_v1(p_user_id uuid,p_attempt uuid)
returns void language sql security invoker set search_path='' as $body$
  select account_closure.release_attempt(p_user_id,p_attempt)
$body$;
revoke all on function public.release_closure_attempt_v1(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.release_closure_attempt_v1(uuid,uuid) to service_role;

-- Operator only. No customer, service or public RPC. Run one batch at a
-- time. Expiration does not confirm closure or authorize deleting a user.
create index in_flight_expiry on account_closure.in_flight(expires_at,account_id);
create function account_closure.clean_expired()
returns integer language sql security invoker set search_path='' as $cleanup$
 with due as materialized (
   select account_id,attempt from account_closure.in_flight
   where expires_at<=statement_timestamp()
   order by expires_at,account_id limit 100 for update skip locked
 ), removed as (
   delete from account_closure.in_flight i using due
   where i.account_id=due.account_id and i.attempt=due.attempt
     and i.expires_at<=statement_timestamp()
   returning 1
 )
 select count(*)::integer from removed
$cleanup$;
revoke all on function account_closure.clean_expired() from public,anon,authenticated,service_role;

-- The setup screen may check the caller's own outstanding deletion.
-- No caller-supplied identifier and no access to the marker table.
create function private.solapath_removal_pending_v1()
returns boolean language plpgsql stable security definer set search_path='' as $status$
declare
 actor uuid:=auth.uid();
 sid uuid:=nullif(auth.jwt()->>'session_id','')::uuid;
begin
 if actor is null or sid is null or not exists(
  select from auth.sessions s join auth.users u on u.id=s.user_id
  where s.id=sid and s.user_id=actor and (s.not_after is null or s.not_after>statement_timestamp())
  and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp()))
 then raise exception 'session unavailable' using errcode='42501'; end if;
 return exists(select from account_closure.pending_auth p where p.account_id=actor);
end;
$status$;
revoke all on function private.solapath_removal_pending_v1() from public,anon,authenticated,service_role;
grant execute on function private.solapath_removal_pending_v1() to authenticated;
create function public.my_account_removal_pending_v1()
returns boolean language sql stable security invoker set search_path='' as $status$
 select private.solapath_removal_pending_v1()
$status$;
revoke all on function public.my_account_removal_pending_v1() from public,anon,authenticated,service_role;
grant execute on function public.my_account_removal_pending_v1() to authenticated;

-- Billing and Ask must stop admitting new requests after the data step,
-- even if Auth is slow or returns a definite failure. The deletion retry
-- uses its own Auth checks above and still works without a profile.
-- Require the reviewed session bridge. Do not replace a changed predicate.
do $check$
begin
 if (select prosrc from pg_proc where oid='billing_candidate.check_active_session(uuid,uuid)'::regprocedure)
    is distinct from $expected$
 select exists(select 1 from auth.sessions s join auth.users u on u.id=s.user_id
 where s.id=p_session and s.user_id=p_account and (s.not_after is null or s.not_after>statement_timestamp())
 and (u.banned_until is null or u.banned_until<=statement_timestamp()) and u.deleted_at is null)
$expected$
 then raise exception 'review billing session predicate'; end if;
end;
$check$;
create or replace function billing_candidate.check_active_session(p_account uuid,p_session uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.sessions s join auth.users u on u.id=s.user_id
 where s.id=p_session and s.user_id=p_account and (s.not_after is null or s.not_after>statement_timestamp())
 and (u.banned_until is null or u.banned_until<=statement_timestamp()) and u.deleted_at is null
 and exists(select from public.profiles p where p.id=p_account)
 and not exists(select from account_closure.pending_auth p where p.account_id=p_account)
 and not exists(select from account_closure.in_flight f where f.account_id=p_account and f.expires_at>statement_timestamp()))
$$;
revoke all on function billing_candidate.check_active_session(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function billing_candidate.check_active_session(uuid,uuid) to service_role;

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


-- A transactional identity restart avoids a nontransactional advance of the existing audit sequence.
alter table public.account_deletion_audit alter column id restart with 1000000000;
alter table public.account_deletion_audit add constraint qualification_reject_audit check (app_version <> 'staging-forced-audit') not valid;
do $fixture$
declare
 holder uuid:=gen_random_uuid(); peer uuid:=gen_random_uuid();
 active_session uuid:=gen_random_uuid(); retry_session uuid:=gen_random_uuid(); peer_session uuid:=gen_random_uuid(); expired_session uuid:=gen_random_uuid();
 house uuid:=gen_random_uuid(); hm uuid:=gen_random_uuid(); pm uuid:=gen_random_uuid();
 holder_chat uuid:=gen_random_uuid(); peer_chat uuid:=gen_random_uuid();
 attempt_id uuid:=gen_random_uuid(); retry_id uuid:=gen_random_uuid();
 failed_audit boolean:=false; denied_lease boolean:=false; denied_setup boolean:=false;
 c integer; before_auth integer; before_profile integer;
begin
 select count(*) into before_auth from auth.users;
 select count(*) into before_profile from public.profiles;
 if holder=peer or exists(select from auth.users where id in (holder,peer)) then raise exception 'fixture collision'; end if;
 if has_function_privilege('anon','public.delete_account_for_session_v1(uuid,uuid,text,uuid)','execute')
 or has_function_privilege('authenticated','public.delete_account_for_session_v1(uuid,uuid,text,uuid)','execute')
 or not has_function_privilege('service_role','public.delete_account_for_session_v1(uuid,uuid,text,uuid)','execute')
 or has_function_privilege('anon','public.delete_account_data(uuid,text)','execute')
 or has_function_privilege('authenticated','public.delete_account_data(uuid,text)','execute')
 or has_function_privilege('service_role','public.delete_account_data(uuid,text)','execute')
 or has_table_privilege('authenticated','account_closure.pending_auth','select')
 or not has_function_privilege('authenticated','public.my_account_removal_pending_v1()','execute')
 or has_function_privilege('anon','public.my_account_removal_pending_v1()','execute') then raise exception 'route privilege mismatch'; end if;
 insert into auth.users(id,raw_app_meta_data) values (holder,'{"solapath_fixture":"closure-qualification-20261220"}'::jsonb),(peer,'{"solapath_fixture":"closure-qualification-20261220"}'::jsonb);
 insert into auth.sessions(id,user_id) values(active_session,holder),(retry_session,holder),(peer_session,peer);
 insert into auth.sessions(id,user_id,not_after) values(expired_session,holder,statement_timestamp()-interval '1 minute');
 insert into public.profiles(id,display_name) values(holder,'Qualification holder'),(peer,'Qualification survivor');
 insert into public.family_profiles(id,profile_id,family_name) values(house,holder,'Qualification household');
 insert into public.family_account_memberships(id,family_profile_id,profile_id,role) values(hm,house,holder,'OWNER'),(pm,house,peer,'ADULT');
 insert into public.ask_conversations(id,user_id,title) values(holder_chat,holder,'Fixture'),(peer_chat,peer,'Survivor');
 insert into public.ask_messages(conversation_id,user_id,role,body) values(holder_chat,holder,'user','Synthetic holder'),(peer_chat,peer,'user','Synthetic survivor');
 insert into public.memories(user_id,category,content) values(holder,'family','Synthetic holder'),(peer,'family','Synthetic survivor');
 insert into public.rate_limit_buckets(identifier,endpoint,tokens,last_refill_at) values(holder::text,'intelligence',7.123456,now()),(peer::text,'intelligence',9.123456,now());
 if public.billing_check_active_session(holder,active_session) is not true or public.billing_check_active_session(holder,peer_session) is not false or public.billing_check_active_session(holder,expired_session) is not false then raise exception 'active session isolation'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',holder,'role','authenticated','session_id',active_session)::text,true);
 set local role authenticated;
 if public.my_account_removal_pending_v1() is not false then raise exception 'unexpected pending status'; end if;
 reset role;
 set local role service_role;
 if public.delete_account_for_session_v1(holder,peer_session,'unknown',attempt_id) is not false or public.delete_account_for_session_v1(holder,expired_session,'unknown',attempt_id) is not false then raise exception 'wrong or expired login allowed'; end if;
 begin
  perform public.delete_account_for_session_v1(holder,active_session,'staging-forced-audit',attempt_id);
 exception when check_violation then
  failed_audit:=true;
 end;
 reset role;
 if not failed_audit or exists(select from account_closure.pending_auth where account_id=holder) or not exists(select from public.profiles where id=holder) or not exists(select from public.ask_messages where user_id=holder) or not exists(select from public.family_profiles where id=house and profile_id=holder) or exists(select from public.account_deletion_audit) then raise exception 'audit failure not atomic'; end if;
 set local role service_role;
 if public.delete_account_for_session_v1(holder,active_session,'unknown',attempt_id) is not true then raise exception 'valid closure refused'; end if;
 reset role;
 if exists(select from public.profiles where id=holder) or exists(select from public.ask_messages where user_id=holder) or exists(select from public.ask_conversations where user_id=holder) or exists(select from public.memories where user_id=holder) or exists(select from public.rate_limit_buckets where identifier=holder::text) or not exists(select from account_closure.pending_auth where account_id=holder) then raise exception 'private cleanup incomplete'; end if;
 if not exists(select from public.family_profiles where id=house and profile_id=peer) or not exists(select from public.family_account_memberships where id=pm and role='OWNER') or not exists(select from public.ask_messages where user_id=peer and body='Synthetic survivor') or not exists(select from public.memories where user_id=peer and content='Synthetic survivor') or not exists(select from public.rate_limit_buckets where identifier=peer::text and tokens=9.123456) then raise exception 'survivor modified'; end if;
 if public.billing_check_active_session(holder,active_session) is not false or public.billing_check_active_session(holder,retry_session) is not false or public.billing_check_active_session(peer,peer_session) is not true then raise exception 'pending auth session guard'; end if;
 if public.billing_reserve_session_ask(holder,active_session,false,false) is distinct from 'disabled' or public.billing_session_ask_allowance(holder,active_session,false) is not null then raise exception 'paused ask mismatch'; end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',holder,'role','authenticated','session_id',retry_session)::text,true);
 set local role authenticated;
 if public.my_account_removal_pending_v1() is not true then raise exception 'second active login cannot read pending status'; end if;
 reset role;
 begin
  insert into public.profiles(id,display_name) values(holder,'Qualification prohibited return');
 exception when sqlstate 'PT409' then denied_setup:=true;
 end;
 if not denied_setup or exists(select from public.profiles where id=holder) then raise exception 'profile recreation allowed'; end if;
 set local role service_role;
 begin
  perform public.delete_account_for_session_v1(holder,retry_session,'unknown',retry_id);
 exception when sqlstate 'PT409' then denied_lease:=true;
 end;
 if not denied_lease then raise exception 'duplicate in-flight closure accepted'; end if;
 perform public.release_closure_attempt_v1(holder,retry_id);
 reset role;
 -- A different attempt may not release the current lease.
 if not exists(select from account_closure.in_flight where account_id=holder and attempt=attempt_id) then raise exception 'wrong lease removed'; end if;
 set local role service_role;
 perform public.release_closure_attempt_v1(holder,attempt_id);
 if public.delete_account_for_session_v1(holder,retry_session,'unknown',retry_id) is not true then raise exception 'retry refused'; end if;
 reset role;
 if (select count(*) from public.account_deletion_audit)<>2 or not exists(select from account_closure.pending_auth where account_id=holder) then raise exception 'retry audit not exact'; end if;
 -- Only the two newly generated, run-marked Auth records exist within this transaction.
 if (select count(*) from auth.users)<>before_auth+2 or (select count(*) from public.profiles)<>before_profile+1 then raise exception 'unexpected existing account changes'; end if;
 perform set_config('solapath.qualification_result',jsonb_build_object('passed',true,'service_only_route',true,'wrong_or_expired_session_denied',true,'audit_rollback',true,'actual_customer_deletion',true,'survivor_family_and_private_history',true,'pending_auth_session_denied',true,'paused_ask',true,'second_login_pending_status',true,'profile_return_denied',true,'lease_conflict_and_retry',true,'two_audit_rows_before_rollback',true,'new_fixtures_only',true)::text,true);
end $fixture$;
select current_setting('solapath.qualification_result',true)::jsonb as qualification_result;
rollback;
