-- SOLAPATH Staging V2 ONLY; synthetic SQL identities and observations, NOT Apple evidence.
-- No real receipts, model egress, public/customer activation, durable state or permission changes.
-- Dual rollback: inner exception subtransaction and explicit outer ROLLBACK.
BEGIN;
SET LOCAL lock_timeout='1500ms';
SET LOCAL statement_timeout='25s';
DO $qa$
DECLARE
 f uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); x uuid:=gen_random_uuid(); r uuid:=gen_random_uuid();
 fs uuid:=gen_random_uuid(); asess uuid:=gen_random_uuid(); ps uuid:=gen_random_uuid(); xs uuid:=gen_random_uuid(); xs2 uuid:=gen_random_uuid(); rs uuid:=gen_random_uuid();
 fam uuid:=gen_random_uuid(); outside_fam uuid:=gen_random_uuid(); fm uuid:=gen_random_uuid(); am uuid:=gen_random_uuid(); xm uuid:=gen_random_uuid();
 -- Deliberately synthetic reserved-number prefix; this is not an Apple JWS or a real receipt.
 fl text:='999999999999999999999999999991'; pl text:='999999999999999999999999999992';
 inv uuid; inv2 uuid; answer text; val jsonb; yes boolean; denied boolean; n int;
 day_utc date:=(statement_timestamp() at time zone 'UTC')::date;
 t timestamptz:=statement_timestamp(); passed text[]:='{}';
BEGIN
 IF billing_candidate.release_enabled() IS DISTINCT FROM FALSE
 OR exists(select from billing_candidate.purchase_binding_config where enabled)
 OR exists(select from billing_candidate.feature_enforcement_config where enabled)
 OR exists(select from billing_candidate.grace_config where enabled)
 OR exists(select from billing_candidate.customer_sandbox_window)
 OR (select count(*) from auth.users)<>4 OR (select count(*) from public.profiles)<>4
 OR (select encode(sha256(convert_to(string_agg(id::text,',' order by id::text),'UTF8')),'hex') from auth.users)<>'aadacf07d79d05f3015365bed4c8d09d6c86bde6fdea1beed5fb7b3ea4d0d258'
 OR (select encode(sha256(convert_to(string_agg(id::text,',' order by id::text),'UTF8')),'hex') from public.profiles)<>'aadacf07d79d05f3015365bed4c8d09d6c86bde6fdea1beed5fb7b3ea4d0d258'
 OR (select jsonb_object_agg(plan,daily_ask) from billing_candidate.usage_limits) IS DISTINCT FROM '{"free":5,"personal_plus":50,"family":50,"complimentary":50,"owner":200}'::jsonb
 OR EXISTS(select from billing_candidate.lineages where original_transaction_id in(fl,pl))
 OR EXISTS(select from billing_candidate.transaction_owners where transaction_id in(fl,pl))
 OR EXISTS(select from auth.users where id in(f,a,p,x,r))
 OR EXISTS(select from pg_trigger where not tgisinternal and tgrelid in ('billing_candidate.purchase_binding_config'::regclass,'billing_candidate.feature_enforcement_config'::regclass,'billing_candidate.lineages'::regclass,'billing_candidate.transaction_owners'::regclass,'billing_candidate.observations'::regclass,'billing_candidate.daily_usage'::regclass,'billing_candidate.family_seats'::regclass,'billing_candidate.family_adult_eligibility'::regclass,'billing_candidate.adult_review_requests'::regclass,'billing_candidate.adult_review_audit'::regclass,'private.app_admins'::regclass,'auth.users'::regclass,'auth.sessions'::regclass,'public.family_profiles'::regclass))
 THEN RAISE EXCEPTION 'baseline_refused'; END IF;
 BEGIN -- All fixture state and private flag changes are inside this subtransaction.
 INSERT INTO auth.users(id,email,raw_app_meta_data) SELECT id,'meter-family-qa-'||id||'@example.invalid','{"solapath_fixture":"meter-family-rollback-20261221"}'::jsonb FROM unnest(ARRAY[f,a,p,x,r]) id;
 INSERT INTO public.profiles(id,display_name,memory_enabled) SELECT id,'Synthetic allowance fixture',false FROM unnest(ARRAY[f,a,p,x,r]) id;
 INSERT INTO auth.sessions(id,user_id,not_after) VALUES(fs,f,t+interval '1 hour'),(asess,a,t+interval '1 hour'),(ps,p,t+interval '1 hour'),(xs,x,t+interval '1 hour'),(xs2,x,t+interval '1 hour'),(rs,r,t+interval '1 hour');
 INSERT INTO public.family_profiles(id,profile_id,family_name,memory_enabled) VALUES(fam,f,'Synthetic allowance household',false),(outside_fam,x,'Synthetic outside household',false);
 INSERT INTO public.family_account_memberships(id,family_profile_id,profile_id,role) VALUES(fm,fam,f,'OWNER'),(am,fam,a,'ADULT'),(xm,outside_fam,x,'OWNER');
 INSERT INTO private.app_admins(profile_id,role,active) VALUES(f,'APP_OWNER',true),(r,'APP_OWNER',true);
 -- Check live closed behavior before any transaction-local gate change.

 SET LOCAL ROLE service_role; SELECT public.billing_reserve_session_ask(x,xs,false,false) INTO answer; RESET ROLE;
 IF (answer='disabled') IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:paused_reserve_disabled'; END IF; passed:=array_append(passed,'paused_reserve_disabled');
 SET LOCAL ROLE service_role; SELECT public.billing_session_ask_allowance(x,xs,false) INTO val; RESET ROLE;
 IF (val IS NULL) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:paused_allowance_hidden'; END IF; passed:=array_append(passed,'paused_allowance_hidden');
 SET LOCAL ROLE service_role; SELECT public.billing_checkout_ask_limits() INTO val; RESET ROLE;
 IF (val IS NULL) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:paused_catalog_hidden'; END IF; passed:=array_append(passed,'paused_catalog_hidden');
 SET LOCAL ROLE service_role; SELECT public.billing_invite_family_seat(f,fam,a) INTO inv; RESET ROLE;
 IF (inv IS NULL) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:paused_invite_denied'; END IF; passed:=array_append(passed,'paused_invite_denied');
 IF (NOT EXISTS(select from billing_candidate.daily_usage where account_id in(f,a,p,x,r))) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:no_use_while_paused'; END IF; passed:=array_append(passed,'no_use_while_paused');
 -- Only our transaction sees these settings. Never commit them; no Apple/customer window exists.
 UPDATE billing_candidate.purchase_binding_config SET enabled=true WHERE singleton AND enabled=false;
 IF NOT FOUND THEN RAISE EXCEPTION 'gate_drift'; END IF;
 UPDATE billing_candidate.feature_enforcement_config SET enabled=true WHERE singleton AND enabled=false;
 IF NOT FOUND THEN RAISE EXCEPTION 'feature_drift'; END IF;
 INSERT INTO billing_candidate.lineages(original_transaction_id,account_id) VALUES(fl,f),(pl,p);
 INSERT INTO billing_candidate.transaction_owners(transaction_id,original_transaction_id) VALUES(fl,fl),(pl,pl);
 INSERT INTO billing_candidate.observations(original_transaction_id,account_id,transaction_id,observed_at,signed_at,product_id,apple_status,expires_at,eligible,environment)
 VALUES (fl,f,fl,t-interval '3 seconds',t-interval '3 seconds','com.rfgforge.solapath.family.monthly',1,t+interval '1 day',true,'Production'),
 (pl,p,pl,t-interval '3 seconds',t-interval '3 seconds','com.rfgforge.solapath.plus.monthly',1,t+interval '1 day',true,'Production');

 IF (billing_candidate.checkout_ask_limits()='{"free":5,"personal_plus":50,"family":50}'::jsonb) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:preapproved_candidate_caps'; END IF; passed:=array_append(passed,'preapproved_candidate_caps');
 SET LOCAL ROLE service_role; SELECT public.billing_session_ask_allowance(x,xs,false) INTO val; RESET ROLE;
 IF (val->>'plan'='free' AND val->>'tier'='free' AND (val->>'remaining')::int=5 AND (val->>'day')::date=day_utc) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:free_initial_allowance'; END IF; passed:=array_append(passed,'free_initial_allowance');
 SET LOCAL ROLE service_role; SELECT public.billing_reserve_session_ask(x,asess,false,false) INTO answer; RESET ROLE;
 IF (answer='unavailable') IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:wrong_session_reserve_denied'; END IF; passed:=array_append(passed,'wrong_session_reserve_denied');
 SET LOCAL ROLE service_role; SELECT public.billing_session_ask_allowance(x,asess,false) INTO val; RESET ROLE;
 IF (val IS NULL) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:wrong_session_allowance_denied'; END IF; passed:=array_append(passed,'wrong_session_allowance_denied');
 SET LOCAL ROLE service_role; SELECT public.billing_reserve_session_ask(x,xs,NULL,false) INTO answer; RESET ROLE;
 IF (answer='unavailable') IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:missing_boolean_denied'; END IF; passed:=array_append(passed,'missing_boolean_denied');
 SET LOCAL ROLE service_role; SELECT public.billing_reserve_session_ask(x,xs,false,true) INTO answer; RESET ROLE;
 IF (answer='upgrade_required') IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:free_advanced_denied'; END IF; passed:=array_append(passed,'free_advanced_denied');
 IF (NOT EXISTS(select from billing_candidate.daily_usage where account_id=x)) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:denied_attempts_not_counted'; END IF; passed:=array_append(passed,'denied_attempts_not_counted');
 INSERT INTO billing_candidate.daily_usage(account_id,day_utc,feature,used) VALUES(x,day_utc-1,'ask',99);
 SET LOCAL ROLE service_role; SELECT public.billing_session_ask_allowance(x,xs,false) INTO val; RESET ROLE;
 IF ((val->>'remaining')::int=5) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:prior_utc_day_not_counted'; END IF; passed:=array_append(passed,'prior_utc_day_not_counted');
 SET LOCAL ROLE service_role; FOR i IN 1..5 LOOP SELECT public.billing_reserve_session_ask(x,CASE WHEN i%2=0 THEN xs2 ELSE xs END,false,false) INTO answer; IF answer IS DISTINCT FROM 'allowed' THEN RAISE EXCEPTION 'free_cap_iteration'; END IF; END LOOP; RESET ROLE;
 IF ((select used from billing_candidate.daily_usage where account_id=x and daily_usage.day_utc=(statement_timestamp() at time zone 'UTC')::date and feature='ask')=5) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:five_free_attempts_shared_across_sessions'; END IF; passed:=array_append(passed,'five_free_attempts_shared_across_sessions');
 SET LOCAL ROLE service_role; SELECT public.billing_reserve_session_ask(x,xs2,false,false) INTO answer; RESET ROLE;
 IF (answer='limit_reached') IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:sixth_free_attempt_denied'; END IF; passed:=array_append(passed,'sixth_free_attempt_denied');
 SET LOCAL ROLE service_role; SELECT public.billing_session_ask_allowance(x,xs,false) INTO val; RESET ROLE;
 IF ((val->>'remaining')::int=0) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:free_allowance_zero'; END IF; passed:=array_append(passed,'free_allowance_zero');
 SET LOCAL ROLE service_role; SELECT public.billing_session_ask_allowance(p,ps,false) INTO val; RESET ROLE;
 IF (val->>'plan'='personal_plus' AND val->>'tier'='personal_plus' AND (val->>'remaining')::int=50) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:plus_initial_allowance'; END IF; passed:=array_append(passed,'plus_initial_allowance');
 SET LOCAL ROLE service_role; FOR i IN 1..50 LOOP SELECT public.billing_reserve_session_ask(p,ps,false,i%2=0) INTO answer; IF answer IS DISTINCT FROM 'allowed' THEN RAISE EXCEPTION 'plus_cap_iteration'; END IF; END LOOP; RESET ROLE;
 IF ((select used from billing_candidate.daily_usage d where d.account_id=p and d.day_utc=(statement_timestamp() at time zone 'UTC')::date)=50) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:plus_50_basic_advanced_shared'; END IF; passed:=array_append(passed,'plus_50_basic_advanced_shared');
 SET LOCAL ROLE service_role; SELECT public.billing_reserve_session_ask(p,ps,false,true) INTO answer; RESET ROLE;
 IF (answer='limit_reached') IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:plus_51_denied'; END IF; passed:=array_append(passed,'plus_51_denied');
 SET LOCAL ROLE service_role; SELECT public.billing_session_ask_allowance(p,ps,false) INTO val; RESET ROLE;
 IF ((val->>'remaining')::int=0) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:plus_allowance_zero'; END IF; passed:=array_append(passed,'plus_allowance_zero');
 SET LOCAL ROLE service_role; SELECT public.billing_session_ask_allowance(f,fs,false) INTO val; RESET ROLE;
 IF (val->>'tier'='family' AND (val->>'remaining')::int=50) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:family_purchaser_50_not_owner_without_mfa'; END IF; passed:=array_append(passed,'family_purchaser_50_not_owner_without_mfa');
 SET LOCAL ROLE service_role; SELECT public.billing_session_ask_allowance(f,fs,true) INTO val; RESET ROLE;
 IF (val IS NULL) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:mfa_owner_allowance_not_customer_offer'; END IF; passed:=array_append(passed,'mfa_owner_allowance_not_customer_offer');
 SET LOCAL ROLE service_role; SELECT public.billing_invite_family_seat(f,fam,a) INTO inv; RESET ROLE;
 IF (inv IS NULL) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:unreviewed_seat_denied'; END IF; passed:=array_append(passed,'unreviewed_seat_denied');
 PERFORM set_config('request.jwt.claim.sub',f::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',f,'session_id',fs,'aal','aal1','exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,true); SET LOCAL ROLE authenticated;
 SELECT public.request_family_adult_review(fm) INTO yes; RESET ROLE;
 IF (yes) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:owner_requests_review'; END IF; passed:=array_append(passed,'owner_requests_review');
 PERFORM set_config('request.jwt.claim.sub',a::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',a,'session_id',asess,'aal','aal1','exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,true); SET LOCAL ROLE authenticated;
 SELECT public.request_family_adult_review(fm) INTO yes; RESET ROLE;
 IF (NOT yes) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:adult_cannot_request_foreign_membership'; END IF; passed:=array_append(passed,'adult_cannot_request_foreign_membership');
 PERFORM set_config('request.jwt.claim.sub',a::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',a,'session_id',asess,'aal','aal1','exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,true); SET LOCAL ROLE authenticated;
 SELECT public.request_family_adult_review(am) INTO yes; RESET ROLE;
 IF (yes) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:adult_requests_own_review'; END IF; passed:=array_append(passed,'adult_requests_own_review');
 PERFORM set_config('request.jwt.claim.sub',a::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',a,'session_id',asess,'aal','aal1','exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,true); SET LOCAL ROLE authenticated;
 SELECT public.get_my_family_adult_review() INTO val; RESET ROLE;
 IF (val->>'state'='pending' AND val->>'membership_id'=am::text) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:pending_review_visible_to_adult'; END IF; passed:=array_append(passed,'pending_review_visible_to_adult');
 PERFORM set_config('request.jwt.claim.sub',a::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',a,'session_id',asess,'aal','aal2','exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,true); SET LOCAL ROLE authenticated;
 denied:=false; BEGIN SELECT public.review_family_adult_eligibility(fm,'approved',true) INTO yes; EXCEPTION WHEN insufficient_privilege THEN denied:=true; END; RESET ROLE;
 IF (denied) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:nonadmin_review_denied'; END IF; passed:=array_append(passed,'nonadmin_review_denied');
 PERFORM set_config('request.jwt.claim.sub',f::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',f,'session_id',fs,'aal','aal2','exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,true); SET LOCAL ROLE authenticated;
 SELECT public.review_family_adult_eligibility(fm,'approved',true) INTO yes; RESET ROLE;
 IF (NOT yes) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:owner_cannot_self_approve'; END IF; passed:=array_append(passed,'owner_cannot_self_approve');
 PERFORM set_config('request.jwt.claim.sub',r::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',r,'session_id',rs,'aal','aal1','exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,true); SET LOCAL ROLE authenticated;
 denied:=false; BEGIN SELECT public.review_family_adult_eligibility(fm,'approved',true) INTO yes; EXCEPTION WHEN insufficient_privilege THEN denied:=true; END; RESET ROLE;
 IF (denied) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:reviewer_aal1_denied'; END IF; passed:=array_append(passed,'reviewer_aal1_denied');
 PERFORM set_config('request.jwt.claim.sub',r::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',r,'session_id',rs,'aal','aal2','exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,true); SET LOCAL ROLE authenticated;
 SELECT public.review_family_adult_eligibility(fm,'approved',false) INTO yes; RESET ROLE;
 IF (NOT yes) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:independent_check_required'; END IF; passed:=array_append(passed,'independent_check_required');
 PERFORM set_config('request.jwt.claim.sub',r::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',r,'session_id',rs,'aal','aal2','exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,true); SET LOCAL ROLE authenticated;
 SELECT public.review_family_adult_eligibility(fm,'approved',true) INTO yes; RESET ROLE;
 IF (yes) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:independent_owner_review_approved'; END IF; passed:=array_append(passed,'independent_owner_review_approved');
 SET LOCAL ROLE service_role; SELECT public.billing_invite_family_seat(f,fam,a) INTO inv; RESET ROLE;
 IF (inv IS NULL) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:one_review_insufficient'; END IF; passed:=array_append(passed,'one_review_insufficient');
 PERFORM set_config('request.jwt.claim.sub',r::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',r,'session_id',rs,'aal','aal2','exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,true); SET LOCAL ROLE authenticated;
 SELECT public.review_family_adult_eligibility(am,'approved',true) INTO yes; RESET ROLE;
 IF (yes) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:independent_adult_review_approved'; END IF; passed:=array_append(passed,'independent_adult_review_approved');
 IF ((select count(*) from billing_candidate.adult_review_audit where account_id in(f,a) and reviewer_id=r and action='approved')=2) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:review_audit_two_approvals'; END IF; passed:=array_append(passed,'review_audit_two_approvals');
 IF ((select count(*) from billing_candidate.family_adult_eligibility where membership_id in(fm,am) and verified_at>t)=2 AND NOT EXISTS(select from billing_candidate.family_membership_authoritative where membership_id in(fm,am))) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:review_written_after_current_statement_boundary'; END IF; passed:=array_append(passed,'review_written_after_current_statement_boundary');
 -- A DO block is one SQL statement. The actual view compares verified_at to statement_timestamp(), while the review writes clock_timestamp(). Simulate a subsequent request ONLY on these two fresh rollback-only rows, preserving eligibility expiration and the real audit records.
 UPDATE billing_candidate.family_adult_eligibility SET verified_at=t-interval '1 second' WHERE (membership_id=fm AND account_id=f) OR (membership_id=am AND account_id=a);
 IF ((select count(*) from billing_candidate.family_membership_authoritative where membership_id in(fm,am))=2) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:both_fixture_reviews_visible_at_simulated_next_statement'; END IF; passed:=array_append(passed,'both_fixture_reviews_visible_at_simulated_next_statement');
 SET LOCAL ROLE service_role; SELECT public.billing_invite_family_seat(p,fam,a) INTO inv; RESET ROLE;
 IF (inv IS NULL) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:personal_plus_cannot_invite_family_seat'; END IF; passed:=array_append(passed,'personal_plus_cannot_invite_family_seat');
 SET LOCAL ROLE service_role; SELECT public.billing_invite_family_seat(f,outside_fam,x) INTO inv; RESET ROLE;
 IF (inv IS NULL) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:foreign_family_invitation_denied'; END IF; passed:=array_append(passed,'foreign_family_invitation_denied');
 SET LOCAL ROLE service_role; SELECT public.billing_invite_family_seat(f,fam,a) INTO inv; RESET ROLE;
 IF (inv IS NOT NULL) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:valid_paid_family_invitation'; END IF; passed:=array_append(passed,'valid_paid_family_invitation');
 SET LOCAL ROLE service_role; SELECT public.billing_invite_family_seat(f,fam,a) INTO inv2; RESET ROLE;
 IF (inv2 IS NULL) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:duplicate_seat_denied'; END IF; passed:=array_append(passed,'duplicate_seat_denied');
 SET LOCAL ROLE service_role; SELECT public.billing_session_ask_allowance(a,asess,false) INTO val; RESET ROLE;
 IF (val->>'tier'='free' AND (val->>'remaining')::int=5) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:pending_seat_does_not_activate_tier'; END IF; passed:=array_append(passed,'pending_seat_does_not_activate_tier');
 SET LOCAL ROLE service_role; SELECT public.billing_reserve_session_ask(a,asess,false,true) INTO answer; RESET ROLE;
 IF (answer='upgrade_required') IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:pending_adult_advanced_denied'; END IF; passed:=array_append(passed,'pending_adult_advanced_denied');
 PERFORM set_config('request.jwt.claim.sub',a::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',a,'session_id',asess,'aal','aal1','exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,true); SET LOCAL ROLE authenticated;
 SELECT private.billing_can_create_family_content(fam) INTO yes; RESET ROLE;
 IF (yes IS NOT TRUE) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:pending_adult_cannot_create_paid_family_content'; END IF; passed:=array_append(passed,'pending_adult_cannot_create_paid_family_content');
 SET LOCAL ROLE service_role; SELECT public.billing_accept_family_seat(x,inv) INTO yes; RESET ROLE;
 IF (NOT yes) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:foreign_accept_denied'; END IF; passed:=array_append(passed,'foreign_accept_denied');
 SET LOCAL ROLE service_role; SELECT public.billing_accept_family_seat(a,inv) INTO yes; RESET ROLE;
 IF (yes) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:recipient_accepts'; END IF; passed:=array_append(passed,'recipient_accepts');
 SET LOCAL ROLE service_role; SELECT public.billing_accept_family_seat(a,inv) INTO yes; RESET ROLE;
 IF (NOT yes) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:accepted_seat_cannot_replay'; END IF; passed:=array_append(passed,'accepted_seat_cannot_replay');
 SET LOCAL ROLE service_role; SELECT count(*) INTO n FROM public.billing_list_family_seats(a) WHERE invitation_id=inv; RESET ROLE;
 IF (n=1) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:recipient_own_seat_visible'; END IF; passed:=array_append(passed,'recipient_own_seat_visible');
 SET LOCAL ROLE service_role; SELECT count(*) INTO n FROM public.billing_list_family_seats(x) WHERE invitation_id=inv; RESET ROLE;
 IF (n=0) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:outsider_seat_hidden'; END IF; passed:=array_append(passed,'outsider_seat_hidden');
 SET LOCAL ROLE service_role; SELECT public.billing_session_ask_allowance(a,asess,false) INTO val; RESET ROLE;
 IF (val->>'plan'='free' AND val->>'tier'='personal_plus' AND (val->>'remaining')::int=50) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:shared_adult_50_allowance'; END IF; passed:=array_append(passed,'shared_adult_50_allowance');
 PERFORM set_config('request.jwt.claim.sub',a::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',a,'session_id',asess,'aal','aal1','exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,true); SET LOCAL ROLE authenticated;
 SELECT private.billing_can_create_family_content(fam) INTO yes; RESET ROLE;
 IF (yes) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:shared_adult_family_content_allowed'; END IF; passed:=array_append(passed,'shared_adult_family_content_allowed');
 PERFORM set_config('request.jwt.claim.sub',x::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',x,'session_id',xs,'aal','aal1','exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,true); SET LOCAL ROLE authenticated;
 SELECT private.billing_can_create_family_content(outside_fam) INTO yes; RESET ROLE;
 IF (yes IS NOT TRUE) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:outside_household_owner_not_paid'; END IF; passed:=array_append(passed,'outside_household_owner_not_paid');
 PERFORM set_config('request.jwt.claim.sub',r::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',r,'session_id',rs,'aal','aal2','exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,true); SET LOCAL ROLE authenticated;
 SELECT private.billing_can_create_family_content(fam) INTO yes; RESET ROLE;
 IF (yes IS NOT TRUE) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:foreign_household_denied_even_mfa_owner'; END IF; passed:=array_append(passed,'foreign_household_denied_even_mfa_owner');
 SET LOCAL ROLE service_role; SELECT public.billing_reserve_session_ask(f,fs,false,true) INTO answer; RESET ROLE;
 IF (answer='allowed') IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:family_owner_advanced_allowed'; END IF; passed:=array_append(passed,'family_owner_advanced_allowed');
 SET LOCAL ROLE service_role; SELECT public.billing_reserve_session_ask(a,asess,false,true) INTO answer; RESET ROLE;
 IF (answer='allowed') IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:shared_adult_advanced_allowed'; END IF; passed:=array_append(passed,'shared_adult_advanced_allowed');
 SET LOCAL ROLE service_role; SELECT public.billing_session_ask_allowance(a,asess,false) INTO val; RESET ROLE;
 IF ((val->>'remaining')::int=49) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:shared_adult_counter_independent'; END IF; passed:=array_append(passed,'shared_adult_counter_independent');
 SET LOCAL ROLE service_role; SELECT public.billing_session_ask_allowance(f,fs,false) INTO val; RESET ROLE;
 IF ((val->>'remaining')::int=49) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:family_owner_counter_independent'; END IF; passed:=array_append(passed,'family_owner_counter_independent');
 SET LOCAL ROLE service_role; FOR i IN 2..50 LOOP SELECT public.billing_reserve_session_ask(a,asess,false,i%2=0) INTO answer; IF answer IS DISTINCT FROM 'allowed' THEN RAISE EXCEPTION 'shared_cap_iteration'; END IF; END LOOP; RESET ROLE;
 SET LOCAL ROLE service_role; SELECT public.billing_reserve_session_ask(a,asess,false,true) INTO answer; RESET ROLE;
 IF (answer='limit_reached') IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:shared_51_denied'; END IF; passed:=array_append(passed,'shared_51_denied');
 SET LOCAL ROLE service_role; SELECT public.billing_revoke_family_seat(x,inv) INTO yes; RESET ROLE;
 IF (NOT yes) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:foreign_revocation_denied'; END IF; passed:=array_append(passed,'foreign_revocation_denied');
 -- Simulated newest observation supersedes older paid fixture. No Apple transaction is made.
 INSERT INTO billing_candidate.observations(original_transaction_id,account_id,transaction_id,observed_at,signed_at,product_id,apple_status,expires_at,eligible,environment)
 VALUES(fl,f,fl,t-interval '2 sec',t-interval '2 sec','com.rfgforge.solapath.family.monthly',2,t-interval '1 day',false,'Production');
 SET LOCAL ROLE service_role; SELECT public.billing_session_ask_allowance(a,asess,false) INTO val; RESET ROLE;
 IF (val->>'tier'='free' AND (val->>'remaining')::int=0) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:expired_purchaser_removes_shared_tier'; END IF; passed:=array_append(passed,'expired_purchaser_removes_shared_tier');
 SET LOCAL ROLE service_role; SELECT public.billing_reserve_session_ask(a,asess,false,true) INTO answer; RESET ROLE;
 IF (answer='upgrade_required') IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:downgraded_adult_advanced_denied'; END IF; passed:=array_append(passed,'downgraded_adult_advanced_denied');
 SET LOCAL ROLE service_role; SELECT public.billing_reserve_session_ask(a,asess,false,false) INTO answer; RESET ROLE;
 IF (answer='limit_reached') IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:downgraded_adult_basic_cap_retained'; END IF; passed:=array_append(passed,'downgraded_adult_basic_cap_retained');
 PERFORM set_config('request.jwt.claim.sub',a::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',a,'session_id',asess,'aal','aal1','exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,true); SET LOCAL ROLE authenticated;
 SELECT private.billing_can_create_family_content(fam) INTO yes; RESET ROLE;
 IF (yes IS NOT TRUE) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:expired_purchaser_blocks_new_content'; END IF; passed:=array_append(passed,'expired_purchaser_blocks_new_content');
 INSERT INTO billing_candidate.observations(original_transaction_id,account_id,transaction_id,observed_at,signed_at,product_id,apple_status,expires_at,eligible,environment)
 VALUES(fl,f,fl,t-interval '1 sec',t-interval '1 sec','com.rfgforge.solapath.family.monthly',1,t+interval '1 day',true,'Production');
 SET LOCAL ROLE service_role; SELECT public.billing_session_ask_allowance(a,asess,false) INTO val; RESET ROLE;
 IF (val->>'tier'='personal_plus' AND (val->>'remaining')::int=0) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:synthetic_recovery_restores_tier_not_counter'; END IF; passed:=array_append(passed,'synthetic_recovery_restores_tier_not_counter');
 PERFORM set_config('request.jwt.claim.sub',r::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',r,'session_id',rs,'aal','aal2','exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,true); SET LOCAL ROLE authenticated;
 SELECT public.review_family_adult_eligibility(am,'revoked',true) INTO yes; RESET ROLE;
 IF (yes) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:independent_reviewer_revokes_adult'; END IF; passed:=array_append(passed,'independent_reviewer_revokes_adult');
 IF (EXISTS(select from billing_candidate.family_seats where invitation_id=inv and state='revoked') AND NOT EXISTS(select from billing_candidate.family_adult_eligibility where membership_id=am)) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:review_revocation_retires_seat'; END IF; passed:=array_append(passed,'review_revocation_retires_seat');
 SET LOCAL ROLE service_role; SELECT public.billing_session_ask_allowance(a,asess,false) INTO val; RESET ROLE;
 IF (val->>'tier'='free' AND (val->>'remaining')::int=0) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:revocation_removes_shared_tier'; END IF; passed:=array_append(passed,'revocation_removes_shared_tier');
 SET LOCAL ROLE service_role; SELECT public.billing_invite_family_seat(f,fam,a) INTO inv2; RESET ROLE;
 IF (inv2 IS NULL) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:cannot_invite_revoked_adult'; END IF; passed:=array_append(passed,'cannot_invite_revoked_adult');
 PERFORM set_config('request.jwt.claim.sub',a::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',a,'session_id',asess,'aal','aal1','exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,true); SET LOCAL ROLE authenticated;
 SELECT private.billing_can_create_family_content(fam) INTO yes; RESET ROLE;
 IF (yes IS NOT TRUE) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:revoked_adult_cannot_create_content'; END IF; passed:=array_append(passed,'revoked_adult_cannot_create_content');
 UPDATE auth.sessions SET not_after=t-interval '1 minute' WHERE id=asess AND user_id=a;
 SET LOCAL ROLE service_role; SELECT public.billing_reserve_session_ask(a,asess,false,false) INTO answer; RESET ROLE;
 IF (answer='unavailable') IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:expired_session_reserve_denied'; END IF; passed:=array_append(passed,'expired_session_reserve_denied');
 SET LOCAL ROLE service_role; SELECT public.billing_session_ask_allowance(a,asess,false) INTO val; RESET ROLE;
 IF (val IS NULL) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:expired_session_allowance_hidden'; END IF; passed:=array_append(passed,'expired_session_allowance_hidden');
 PERFORM set_config('request.jwt.claim.sub',a::text,true); PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',a,'session_id',asess,'aal','aal1','exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,true); SET LOCAL ROLE authenticated;
 denied:=false; BEGIN SELECT public.get_my_family_adult_review() INTO val; EXCEPTION WHEN insufficient_privilege THEN denied:=true; END; RESET ROLE;
 IF (denied) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:expired_session_review_denied'; END IF; passed:=array_append(passed,'expired_session_review_denied');
 IF ((select sum(used) from billing_candidate.daily_usage d where d.account_id in(f,a,p,x,r) and d.day_utc=(statement_timestamp() at time zone 'UTC')::date)=106) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'case_failed:exact_fixture_counter_conservation'; END IF; passed:=array_append(passed,'exact_fixture_counter_conservation');
 IF (statement_timestamp() at time zone 'UTC')::date IS DISTINCT FROM (clock_timestamp() at time zone 'UTC')::date THEN RAISE EXCEPTION 'utc_midnight_retry'; END IF;
 -- Force rollback of ALL prior fixture writes, flags, review/seat records and counters.
 RAISE SQLSTATE 'QA001' USING MESSAGE='intended_fixture_rollback';
 EXCEPTION WHEN SQLSTATE 'QA001' THEN
 IF SQLERRM<>'intended_fixture_rollback' THEN RAISE; END IF;
 END;
 RESET ROLE;
 IF billing_candidate.release_enabled() IS DISTINCT FROM false
 OR EXISTS(select from billing_candidate.feature_enforcement_config where enabled)
 OR EXISTS(select from auth.users where id in(f,a,p,x,r))
 OR EXISTS(select from billing_candidate.observations where original_transaction_id in(fl,pl))
 OR EXISTS(select from billing_candidate.daily_usage where account_id in(f,a,p,x,r))
 OR EXISTS(select from billing_candidate.family_seats where purchaser_id=f OR recipient_id=a)
 THEN RAISE EXCEPTION 'rollback_not_clean'; END IF;
 passed:=array_append(passed,'subtransaction_restored_all_scope');
 PERFORM set_config('solapath.meter_family_qa_result',to_jsonb(passed)::text,true);
END $qa$;
SELECT jsonb_array_length(current_setting('solapath.meter_family_qa_result')::jsonb) AS passed,current_setting('solapath.meter_family_qa_result')::jsonb AS cases,public.billing_release_enabled() AS release_enabled;
ROLLBACK;
