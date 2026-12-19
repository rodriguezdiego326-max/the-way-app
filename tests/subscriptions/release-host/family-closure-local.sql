-- Test input for deletion-local-auth.mjs on an empty, disposable Supabase stack only.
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
 seat uuid; a jsonb; report jsonb:='{}'; who uuid; attempt_id uuid:=gen_random_uuid(); reason text;
begin
 if exists(select from auth.users) or exists(select from billing_candidate.lineages)
  or billing_candidate.release_enabled() is not false
  or exists(select from public.account_deletion_audit)
 then raise exception 'need empty local fixture'; end if;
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
  insert into public.memories(user_id,category,content) values (holder,'work','QA'),(guest,'work','QA');
  insert into public.ask_conversations(user_id,title) values (holder,'QA'),(guest,'QA');
  insert into public.ask_messages(user_id,conversation_id,role,body)
   select user_id,id,'user','QA' from public.ask_conversations where user_id in (holder,guest);
  insert into public.rate_limit_buckets(identifier,endpoint,tokens,last_refill_at)
   values(holder::text,'intelligence',1,t),(guest::text,'intelligence',1,t);
  insert into public.ai_usage_log(user_id,provider,model)
   values(holder,'fixture','QA'),(guest,'fixture','QA');
  insert into public.theological_concern_reports(user_id,query_id,concern_category)
    values(holder,'QA','other'),(guest,'QA','other');
  if has_function_privilege('service_role','public.delete_account_data(uuid,text)','EXECUTE')
   or has_function_privilege('anon','public.delete_account_for_session_v1(uuid,uuid,text,uuid)','EXECUTE')
   or has_function_privilege('authenticated','public.delete_account_for_session_v1(uuid,uuid,text,uuid)','EXECUTE')
  then raise exception 'unsafe access'; end if;
  set local role service_role;
  if public.delete_account_for_session_v1(holder,gs,'unknown',gen_random_uuid()) is distinct from false
   or public.delete_account_for_session_v1(guest,expired_login,'unknown',gen_random_uuid()) is distinct from false
  then raise exception 'wrong session'; end if;
  reset role;
  if exists(select from account_closure.in_flight) then raise exception 'invalid lease'; end if;
  report:=report||'{"restricted_rpc":true,"foreign_and_expired_denied":true}';
  -- Force a failure on the final insert into the just-created audit table.
  -- The exception rolls the constraint back along with the target's changes.
  begin
   alter table public.account_deletion_audit add constraint trial_stop check (event <> 'account_deletion');
   set local role service_role;
   perform public.delete_account_for_session_v1(holder,hs,'unknown',attempt_id);
   reset role;
   raise exception 'fault missed';
  exception when check_violation then
   get stacked diagnostics reason=constraint_name;
   if reason is distinct from 'trial_stop' then raise; end if;
  end;
  if exists(select from account_closure.in_flight)
   or exists(select from account_closure.pending_auth)
   or exists(select from public.account_deletion_audit)
   or (select profile_id from public.family_profiles where id=house) is distinct from holder
   or billing_candidate.resolve_shared_family(guest) is null
   or not exists(select from public.profiles where id=holder)
   or not exists(select from public.ask_messages where user_id=holder)
   or not exists(select from public.memories where user_id=holder)
   or not exists(select from public.theological_concern_reports where user_id=holder)
  then raise exception 'partial application after fault'; end if;
  report:=report||'{"audit_failure_restores_owner_data_seat_and_lease":true}';
  set local role service_role;
  if public.delete_account_for_session_v1(holder,hs,'unknown',attempt_id) is distinct from true
  then raise exception 'retry failed'; end if;
  begin
   perform public.delete_account_for_session_v1(holder,hs,'unknown',gen_random_uuid());
   raise exception 'duplicate allowed';
  exception when sqlstate 'PT409' then null;
  end;
  reset role;
  if (select count(*) from public.account_deletion_audit)<>1
   or not exists(select from public.account_deletion_audit where app_version='unknown' and event='account_deletion')
   or not exists(select from account_closure.in_flight where account_id=holder and attempt=attempt_id)
   or not exists(select from auth.users where id=holder)
  then raise exception 'unexpected audit, lease or Auth boundary'; end if;
  foreach who in array array[holder,guest] loop
   if (exists(select from public.profiles where id=who))<>(who=guest)
    or (exists(select from public.memories where user_id=who))<>(who=guest)
    or (exists(select from public.ask_messages where user_id=who))<>(who=guest)
    or (exists(select from public.ask_conversations where user_id=who))<>(who=guest)
    or (exists(select from public.ai_usage_log where user_id=who))<>(who=guest)
    or (exists(select from public.rate_limit_buckets where identifier=who::text))<>(who=guest)
    or (exists(select from public.theological_concern_reports where user_id=who))<>(who=guest)
   then raise exception 'data isolation'; end if;
  end loop;
  report:=report||'{"retry_once":true,"duplicate_conflict":true,"audit_once_auth_pending":true,"survivor_isolation":true}';
  -- Auth and the deleted profile are distinct. A still-valid token must
  -- not authorize a new lookup, reservation or checkout after data erasure.
  set local role service_role;
  if public.billing_check_active_session(holder,hs) is distinct from false
   or public.billing_session_ask_allowance(holder,hs,false) is not null
   or public.billing_reserve_session_ask(holder,hs,false,true) is distinct from 'unavailable'
   or public.billing_check_active_session(guest,gs) is distinct from true
  then raise exception 'pending Auth admitted work or blocked survivor'; end if;
  perform public.release_closure_attempt_v1(holder,gen_random_uuid());
  reset role;
  if not exists(select from account_closure.in_flight where account_id=holder and attempt=attempt_id)
  then raise exception 'unrelated release'; end if;
  -- Mimic a definite Auth failure, when the service releases its own
  -- attempt so that the person can immediately retry the deletion.
  set local role service_role;
  perform public.release_closure_attempt_v1(holder,attempt_id);
  reset role;
  if exists(select from account_closure.in_flight where account_id=holder)
   or public.billing_check_active_session(holder,hs) is distinct from false
   or public.billing_session_ask_allowance(holder,hs,false) is not null
   or public.billing_reserve_session_ask(holder,hs,false,false) is distinct from 'unavailable'
   or exists(select from billing_candidate.daily_usage where account_id=holder)
  then raise exception 'profile-free access after lease release'; end if;
  if not exists(select from account_closure.pending_auth where account_id=holder)
   or exists(select from account_closure.pending_auth where account_id=guest)
   or account_closure.clean_expired()<>0
  then raise exception 'unexpected outstanding deletion'; end if;
  begin
   insert into public.profiles(id,display_name) values(holder,'Retry');
   raise exception 'recreated profile';
  exception when sqlstate 'PT409' then
   if sqlerrm<>'account closure pending' then raise; end if;
  end;
  if exists(select from public.profiles where id=holder)
   or public.billing_check_active_session(holder,hs) is distinct from false
   or public.billing_session_ask_allowance(holder,hs,false) is not null
   or public.billing_reserve_session_ask(holder,hs,false,true) is distinct from 'unavailable'
   or exists(select from billing_candidate.daily_usage where account_id=holder)
  then raise exception 'profile return reopened service'; end if;
  report:=report||'{"released_lease_still_closed":true,"profile_return_rejected":true,"ask_remains_closed":true}';
  report:=report||'{"pending_auth_closed":true,"unrelated_release_denied":true,"auth_failure_no_spend":true}';
  if (select profile_id from public.family_profiles where id=house) is distinct from guest
   or (select role from public.family_account_memberships where id=gm) is distinct from 'OWNER'
   or exists(select from public.family_account_memberships where id=hm)
   or billing_candidate.resolve_shared_family(guest) is not null
   or public.billing_bind_purchase(family_original,guest,family_original,t-interval '10 seconds',t-interval '10 seconds',sku,t+interval '1 day') is distinct from 'ownership_conflict'
  then raise exception 'household or purchase transfer'; end if;
  a:=public.billing_session_ask_allowance(guest,gs,false);
  if a->>'plan' is distinct from 'personal_plus' or a->>'remaining' is distinct from '44'
   or public.billing_session_ask_allowance(guest,gs2,false) is distinct from a
  then raise exception 'independent plan or usage lost'; end if;
  report:=report||'{"household_successor_no_seat":true,"original_purchase_protected":true,"independent_plan_and_spend":true}';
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
 perform set_config('solapath.local_closure_result',report::text,true);
end;
$trial$;
select current_setting('solapath.local_closure_result')::jsonb as rolled_back;
rollback;
