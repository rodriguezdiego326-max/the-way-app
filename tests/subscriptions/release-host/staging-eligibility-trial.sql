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
 seat uuid; a jsonb; report jsonb:='{}'; who uuid;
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
 if exists(select from pg_trigger where tgrelid='billing_candidate.family_adult_eligibility'::regclass and not tgisinternal)
 then raise exception 'review eligibility triggers'; end if;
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
  foreach who in array array[hm,gm] loop
   update billing_candidate.family_adult_eligibility set verified_at=t-interval '2 days',expires_at=t-interval '1 day'
    where membership_id=who and account_id in (holder,guest);
   if not found then raise exception 'missing fixture approval'; end if;
   if billing_candidate.accept_family_seat(guest,seat) is distinct from false
    or billing_candidate.resolve_shared_family(guest) is not null
    or public.billing_reserve_session_ask(guest,gs2,false,true) is distinct from 'upgrade_required'
   then raise exception 'lapsed review accepted'; end if;
   update billing_candidate.family_adult_eligibility set verified_at=t-interval '1 day',expires_at=t+interval '1 day'
    where membership_id=who and account_id in (holder,guest);
   if billing_candidate.resolve_shared_family(guest) is not null then raise exception 'automatic acceptance'; end if;
  end loop;
  report:=report||'{"pending_holder_expiry":true,"pending_guest_expiry":true,"explicit_acceptance":true}';
  if billing_candidate.accept_family_seat(guest,seat) is not true then raise exception 'acceptance'; end if;
  a:=public.billing_session_ask_allowance(guest,gs2,false);
  if a->>'plan' is distinct from 'free' or a->>'tier' is distinct from 'personal_plus' or a->>'remaining' is distinct from '45'
  then raise exception 'shared allowance'; end if;
  if public.billing_reserve_session_ask(guest,gs2,false,true) is distinct from 'allowed' then raise exception 'advanced'; end if;
  foreach who in array array[hm,gm] loop
   update billing_candidate.family_adult_eligibility set verified_at=t-interval '2 days',expires_at=t-interval '1 day'
    where membership_id=who and account_id in (holder,guest);
   a:=public.billing_session_ask_allowance(guest,gs,false);
   if a->>'tier' is distinct from 'free' or a->>'remaining' is distinct from '0'
    or public.billing_session_ask_allowance(guest,gs2,false) is distinct from a
    or public.billing_reserve_session_ask(guest,gs2,false,true) is distinct from 'upgrade_required'
    or public.billing_reserve_session_ask(guest,gs,false,false) is distinct from 'limit_reached'
    or billing_candidate.resolve_purchaser(holder) is distinct from 'family'
   then raise exception 'lapsed sharing access'; end if;
   update billing_candidate.family_adult_eligibility set verified_at=t-interval '1 day',expires_at=t+interval '1 day'
    where membership_id=who and account_id in (holder,guest);
   a:=public.billing_session_ask_allowance(guest,gs,false);
   if a->>'tier' is distinct from 'personal_plus' or a->>'remaining' is distinct from '44'
    or public.billing_session_ask_allowance(guest,gs2,false) is distinct from a
   then raise exception 'reapproval or usage'; end if;
  end loop;
  report:=report||'{"both_review_lapses":true,"two_session_clamp":true,"reapproval_prior_usage":true}';
  if public.billing_bind_purchase(personal_original,guest,personal_original,t-interval '4 seconds',t-interval '4 seconds',plus,t+interval '1 day') is distinct from 'stored'
  then raise exception 'independent subscription'; end if;
  update billing_candidate.family_adult_eligibility set verified_at=t-interval '2 days',expires_at=t-interval '1 day'
    where membership_id=gm and account_id=guest;
  a:=public.billing_session_ask_allowance(guest,gs2,false);
  if a->>'plan' is distinct from 'personal_plus' or a->>'remaining' is distinct from '44'
   or billing_candidate.resolve_shared_family(guest) is not null then raise exception 'independent access'; end if;
  if billing_candidate.record_observation(personal_original,guest,personal_original,t,t,plus,2,t,false,'Production') is distinct from 'stored'
  then raise exception 'personal expiry'; end if;
  a:=public.billing_session_ask_allowance(guest,gs,false);
  if a->>'tier' is distinct from 'free' or a->>'remaining' is distinct from '0'
   or public.billing_session_ask_allowance(guest,gs2,false) is distinct from a
   or (select used from billing_candidate.daily_usage where account_id=guest and day_utc=d and feature='ask') is distinct from 6
  then raise exception 'double expiry'; end if;
  report:=report||'{"independent_access":true,"double_expiry":true}';
  raise exception using errcode='P7142',message='rollback complete trial';
 exception when sqlstate 'P7142' then
  if sqlerrm<>'rollback complete trial' then raise; end if;
 end;
 if billing_candidate.release_enabled() is not false
  or exists(select from auth.users where id in (holder,guest))
  or exists(select from auth.sessions where id in (gs,gs2,hs,expired_login))
  or exists(select from billing_candidate.lineages where account_id in (holder,guest))
  or exists(select from billing_candidate.family_adult_eligibility where membership_id in (hm,gm))
  or exists(select from billing_candidate.transaction_owners where transaction_id in (family_original,personal_original))
  or exists(select from public.family_profiles where id=house)
  or exists(select from billing_candidate.daily_usage where account_id in (holder,guest))
 then raise exception 'baseline not restored'; end if;
 perform set_config('solapath.staging_result',report::text,true);
end;
$trial$;
select current_setting('solapath.staging_result')::jsonb as rolled_back;
rollback;
