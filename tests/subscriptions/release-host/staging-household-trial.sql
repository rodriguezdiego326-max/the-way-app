-- Only for the known Staging V2 schema. Uses invented rows in an
-- exception subtransaction inside an outer rollback. No remote calls.
begin;
set local lock_timeout='1s';
set local statement_timeout='12s';
set local search_path=pg_catalog;
do $trial$
declare
 holder uuid:=gen_random_uuid(); guest uuid:=gen_random_uuid();
 hs uuid:=gen_random_uuid(); gs uuid:=gen_random_uuid(); gs2 uuid:=gen_random_uuid(); expired_login uuid:=gen_random_uuid();
 house uuid:=gen_random_uuid(); hm uuid:=gen_random_uuid(); gm uuid:=gen_random_uuid();
 family_original text:=floor(10000000000000000000::numeric+random()::numeric*80000000000000000000)::text;
 personal_original text:=(family_original::numeric+1)::text;
 sku text:='com.rfgforge.solapath.family.monthly'; plus text:='com.rfgforge.solapath.plus.annual';
 t timestamptz:=statement_timestamp(); d date:=(t at time zone 'UTC')::date;
 seat uuid; a jsonb; report jsonb:='{}'; p_user_id uuid;
 v_membership public.family_account_memberships%rowtype; v_successor uuid;
begin
 if (select encode(sha256(convert_to(string_agg(c.relname||':'||c.oid::text,',' order by c.relname),'UTF8')),'hex') from pg_catalog.pg_class c where c.relnamespace='billing_candidate'::regnamespace and c.relname in ('customer_sandbox_receipts','sandbox_family_grace','customer_sandbox_window','staging_family_apple_sandbox_events','observations','grace_evidence','refresh_jobs') and c.relkind='r') is distinct from 'd0c74f284cba939f6550d704f41e6ebd78f8096ba4993b58a480188dd6e3f50b'
 then raise exception 'unexpected staging fingerprint'; end if;
 if not pg_try_advisory_xact_lock(724363,12018) then raise exception 'busy'; end if;
 if billing_candidate.release_enabled() is not false
 or exists(select from billing_candidate.customer_sandbox_window)
 or exists(select from billing_candidate.refresh_jobs where state<>'review' or lease_token is not null)
 or exists(select from billing_candidate.notification_inbox where lease_token is not null or (environment='Production' and state='queued'))
 or exists(select from pg_trigger where not tgisinternal and tgrelid in
 ('billing_candidate.purchase_binding_config'::regclass,'auth.users'::regclass,'auth.sessions'::regclass,'public.profiles'::regclass))
 then raise exception 'review non-idle environment'; end if;
 if (select count(*) from billing_candidate.usage_limits where (plan='free' and daily_ask=5) or (plan in ('family','personal_plus') and daily_ask=50))<>3
 then raise exception 'recheck limits'; end if;
 if exists(select from billing_candidate.lineages where original_transaction_id in (family_original,personal_original))
 or exists(select from billing_candidate.transaction_owners where transaction_id in (family_original,personal_original))
 then raise exception 'collision'; end if;
 begin
  insert into auth.users(id) values (holder),(guest);
  insert into auth.sessions(id,user_id) values(hs,holder),(gs,guest),(gs2,guest);
  insert into auth.sessions(id,user_id,not_after) values(expired_login,guest,t-interval '1 minute');
  insert into public.profiles(id,display_name) values(holder,'Synthetic holder'),(guest,'Synthetic guest');
  insert into public.family_profiles(id,profile_id,family_name) values(house,holder,'QA');
  insert into public.family_account_memberships(id,family_profile_id,profile_id,role)
   values(hm,house,holder,'OWNER'),(gm,house,guest,'ADULT');
  if public.billing_reserve_session_ask(holder,hs,false,false) is distinct from 'disabled'
   or public.billing_session_ask_allowance(guest,gs,false) is not null
  then raise exception 'closed behavior'; end if;
  -- The flag is visible only to this subtransaction. Neither checkout
  -- nor any public user can observe a release, even during the trial.
  update billing_candidate.purchase_binding_config set enabled=true where singleton and not enabled;
  if not found then raise exception 'switch changed'; end if;
  if public.billing_reserve_session_ask(guest,hs,false,false) is distinct from 'unavailable'
   or public.billing_reserve_session_ask(guest,gs,false,true) is distinct from 'upgrade_required'
  then raise exception 'session and free boundaries'; end if;
  insert into billing_candidate.daily_usage values(guest,d-1,'ask',5),(guest,d,'ask',4);
  a:=public.billing_session_ask_allowance(guest,gs,false);
  if a->>'remaining' is distinct from '1' or a->>'plan' is distinct from 'free' then raise exception 'daily reset'; end if;
  if public.billing_reserve_session_ask(guest,gs,false,false) is distinct from 'allowed' then raise exception 'last use'; end if;
  if public.billing_reserve_session_ask(guest,gs2,false,false) is distinct from 'limit_reached' then raise exception 'duplicate spend'; end if;
  report:=report||'{"free_last_use":true,"prior_day_and_other_session":true}';
  if billing_candidate.record_observation(family_original,holder,family_original,t-interval '10 seconds',t-interval '10 seconds',sku,1,t+interval '1 day',true,'Sandbox') is distinct from 'rejected'
  then raise exception 'sandbox accepted'; end if;
  if public.billing_bind_purchase(family_original,holder,family_original,t-interval '10 seconds',t-interval '10 seconds',sku,t+interval '1 day') is distinct from 'stored'
  then raise exception 'synthetic purchase'; end if;
  if public.billing_bind_purchase(family_original,holder,family_original,t-interval '10 seconds',t-interval '10 seconds',sku,t+interval '1 day') is distinct from 'already_stored'
   or public.billing_bind_purchase(family_original,guest,family_original,t-interval '10 seconds',t-interval '10 seconds',sku,t+interval '1 day') is distinct from 'ownership_conflict'
  then raise exception 'duplicate or transfer'; end if;
  a:=public.billing_session_ask_allowance(holder,hs,false);
  if a->>'plan' is distinct from 'family' or a->>'remaining' is distinct from '50'
   or billing_candidate.invite_family_seat(holder,house,guest) is not null then raise exception 'before eligibility'; end if;
  insert into billing_candidate.family_adult_eligibility(membership_id,account_id,verified_at,expires_at)
   values(hm,holder,t-interval '1 day',t+interval '1 day'),(gm,guest,t-interval '1 day',t+interval '1 day');
  seat:=billing_candidate.invite_family_seat(holder,house,guest);
  if seat is null or billing_candidate.accept_family_seat(holder,seat) is not false
   or billing_candidate.resolve_shared_family(guest) is not null then raise exception 'pending seat'; end if;
  if billing_candidate.accept_family_seat(guest,seat) is not true then raise exception 'acceptance'; end if;
  a:=public.billing_session_ask_allowance(guest,gs2,false);
  if a->>'plan' is distinct from 'free' or a->>'tier' is distinct from 'personal_plus' or a->>'remaining' is distinct from '45'
  then raise exception 'shared allowance'; end if;
  if public.billing_reserve_session_ask(guest,gs2,false,true) is distinct from 'allowed' then raise exception 'advanced'; end if;
  -- Revoke a still-current simulated subscription, then roll this branch
  -- back before exercising independent personal access and account erasure.
  begin
   if public.billing_session_ask_allowance(guest,expired_login,false) is not null
    or public.billing_reserve_session_ask(guest,expired_login,false,true) is distinct from 'unavailable'
    or (select used from billing_candidate.daily_usage where account_id=guest and day_utc=d and feature='ask') is distinct from 6
   then raise exception 'expired session spent a use'; end if;
   insert into public.memories(user_id,category,content) values (holder,'work','QA'),(guest,'work','QA');
   insert into public.ask_conversations(user_id,title) values (holder,'QA'),(guest,'QA');
   insert into public.ask_messages(user_id,conversation_id,role,body)
    select user_id,id,'user','QA' from public.ask_conversations where user_id in (holder,guest);
   if billing_candidate.record_observation(family_original,holder,family_original,t-interval '5 seconds',t-interval '5 seconds',sku,5,t+interval '1 day',false,'Production') is distinct from 'stored'
   then raise exception 'revoke while paid end is in future'; end if;
   if billing_candidate.record_observation(family_original,holder,family_original,t-interval '5 seconds',t-interval '5 seconds',sku,5,t+interval '1 day',false,'Production') is distinct from 'already_stored'
    or billing_candidate.record_observation(family_original,holder,family_original,t-interval '4 seconds',t-interval '5 seconds',sku,1,t+interval '1 day',true,'Production') is distinct from 'stale'
    or billing_candidate.record_observation(family_original,holder,family_original,t-interval '3 seconds',t-interval '3 seconds',sku,1,t+interval '1 day',true,'Sandbox') is distinct from 'rejected'
   then raise exception 'duplicate revocation or replay'; end if;
   a:=public.billing_session_ask_allowance(holder,hs,false);
   if a->>'plan' is distinct from 'free' or a->>'remaining' is distinct from '5'
    or public.billing_reserve_session_ask(holder,hs,false,true) is distinct from 'upgrade_required'
    or billing_candidate.resolve_shared_family(guest) is not null
   then raise exception 'revoked purchaser or sharing'; end if;
   a:=public.billing_session_ask_allowance(guest,gs,false);
   if a->>'tier' is distinct from 'free' or a->>'remaining' is distinct from '0'
    or public.billing_session_ask_allowance(guest,gs2,false) is distinct from a
    or public.billing_reserve_session_ask(guest,gs,false,false) is distinct from 'limit_reached'
    or public.billing_reserve_session_ask(guest,gs2,false,true) is distinct from 'upgrade_required'
    or (select used from billing_candidate.daily_usage where account_id=guest and day_utc=d and feature='ask') is distinct from 6
   then raise exception 'spent quota reappeared'; end if;
   if (select count(distinct user_id) from public.ask_messages where user_id in (holder,guest) and body='QA')<>2
    or (select count(distinct user_id) from public.memories where user_id in (holder,guest) and content='QA')<>2
    or (select count(*) from public.family_account_memberships where family_profile_id=house)<>2
   then raise exception 'revocation lost saved content or membership'; end if;
   raise exception using errcode='P7143',message='undo revocation branch';
  exception when sqlstate 'P7143' then
   if sqlerrm<>'undo revocation branch' then raise; end if;
  end;
  if billing_candidate.resolve_shared_family(guest) is distinct from house
   or exists(select from public.ask_messages where user_id in (holder,guest))
   or exists(select from public.memories where user_id in (holder,guest))
  then raise exception 'revocation branch leaked'; end if;
  report:=report||'{"expired_session_blocked":true,"revocation_replay_blocked":true,"shared_quota_clamped":true,"saved_data_preserved":true}';
  if public.billing_bind_purchase(personal_original,guest,personal_original,t,t,plus,t+interval '1 day') is distinct from 'stored'
  then raise exception 'own plan'; end if;
  if billing_candidate.revoke_family_seat(holder,seat) is not true then raise exception 'revocation'; end if;
  a:=public.billing_session_ask_allowance(guest,gs,false);
  if a->>'plan' is distinct from 'personal_plus' or a->>'remaining' is distinct from '44'
   or billing_candidate.resolve_shared_family(guest) is not null then raise exception 'own plan after removal'; end if;
  if billing_candidate.record_observation(family_original,holder,family_original,t,t,sku,2,t,false,'Production') is distinct from 'stored'
   then raise exception 'expire'; end if;
  if billing_candidate.resolve_purchaser(holder) is distinct from 'free' then raise exception 'ended plan'; end if;
  report:=report||'{"sandbox_refused":true,"duplicate_and_owner":true,"family_invitation":true,"expiry":true,"personal_plan_preserved":true}';
  -- Rehearse only the installed subset of the pinned deletion procedure.
  -- This explicitly does not install, call or certify the full RPC.
  insert into public.memories(user_id,category,content) values (holder,'work','QA'),(guest,'work','QA');
  insert into public.ask_conversations(user_id,title) values (holder,'QA'),(guest,'QA');
  insert into public.ask_messages(user_id,conversation_id,role,body)
   select user_id,id,'user','QA' from public.ask_conversations where user_id in (holder,guest);
  insert into public.rate_limit_buckets(identifier,endpoint,tokens,last_refill_at)
   values(holder::text,'intelligence',1,t),(guest::text,'intelligence',1,t);
  insert into public.ai_usage_log(user_id,provider,model)
   values(holder,'fixture','QA'),(guest,'fixture','QA');
  p_user_id:=holder;
  for pass in 1..3 loop
   begin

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
UPDATE public.church_profiles SET user_id = NULL, source = 'released' WHERE user_id = p_user_id;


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


    if pass=1 then raise exception using errcode='P7141',message='simulate interruption'; end if;
   exception when sqlstate 'P7141' then
    if pass<>1 or sqlerrm<>'simulate interruption' then raise; end if;
   end;
   if (select count(*) from public.profiles where id=holder)<>(case when pass=1 then 1 else 0 end)
    or (select count(*) from public.ask_conversations where user_id=holder)<>(case when pass=1 then 1 else 0 end)
    or (select count(*) from public.ask_messages where user_id=holder)<>(case when pass=1 then 1 else 0 end)
    or (select count(*) from public.memories where user_id=holder)<>(case when pass=1 then 1 else 0 end)
    or (select count(*) from public.rate_limit_buckets where identifier=holder::text)<>(case when pass=1 then 1 else 0 end)
    or (select count(*) from public.ai_usage_log where user_id=holder)<>(case when pass=1 then 1 else 0 end)
    or (select profile_id from public.family_profiles where id=house) is distinct from (case when pass=1 then holder else guest end)
   then raise exception 'holder or successor state on %',pass; end if;
   if (select count(*) from public.ask_messages where user_id=guest)<>1
    or (select count(*) from public.memories where user_id=guest)<>1
    or (select count(*) from public.ai_usage_log where user_id=guest)<>1
    or (select count(*) from public.rate_limit_buckets where identifier=guest::text)<>1
    or (select count(*) from public.family_account_memberships where family_profile_id=house and role='OWNER')<>1
    or billing_candidate.resolve_purchaser(guest) is distinct from 'personal_plus'
    or (select used from billing_candidate.daily_usage where account_id=guest and day_utc=d) is distinct from 6
   then raise exception 'peer state on %',pass; end if;
  end loop;
  report:=report||'{"partial_data_cleanup":true,"interruption_and_retry":true,"successor_preserved":true}';
  raise exception using errcode='P7142',message='rollback complete trial';
 exception when sqlstate 'P7142' then
  if sqlerrm<>'rollback complete trial' then raise; end if;
 end;
 if billing_candidate.release_enabled() is not false
  or exists(select from auth.users where id in (holder,guest))
  or exists(select from auth.sessions where id in (gs,gs2,hs,expired_login))
  or exists(select from billing_candidate.lineages where account_id in (holder,guest))
  or exists(select from public.family_profiles where id=house)
  or exists(select from billing_candidate.daily_usage where account_id in (holder,guest))
 then raise exception 'baseline not restored'; end if;
 perform set_config('solapath.staging_result',report::text,true);
end;
$trial$;
select current_setting('solapath.staging_result')::jsonb as rolled_back;
rollback;
