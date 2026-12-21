-- Append only after schema.sql inside BEGIN; always ROLLBACK.
DO $qa$
declare
 r uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); x uuid:=gen_random_uuid();
 os uuid:=gen_random_uuid(); asid uuid:=gen_random_uuid(); xs uuid:=gen_random_uuid();
 fam uuid:=gen_random_uuid(); om uuid:=gen_random_uuid(); am uuid:=gen_random_uuid();
 t timestamptz:=statement_timestamp(); start_at timestamptz; end_at timestamptz;
 orig text:='999999999999999999999999999981'; tx1 text:='999999999999999999999999999981';tx2 text:='999999999999999999999999999982';
 p jsonb; p2 jsonb; v jsonb; notice_id uuid:=gen_random_uuid(); refund_id uuid:=gen_random_uuid(); notice_time timestamptz; passed text[]:='{}'; oe text; ae text; marker text;
begin
 if public.billing_release_enabled() is distinct from false
 or (select enabled from billing_candidate.purchase_binding_config where singleton) is distinct from false
 or (select enabled from billing_candidate.feature_enforcement_config where singleton) is distinct from false
 or (select enabled from billing_candidate.grace_config where singleton) is distinct from false
 or exists(select from billing_candidate.customer_sandbox_window)
 or (select count(*) from auth.users)<>4 or (select count(*) from public.profiles)<>4
 or (select encode(sha256(convert_to(string_agg(id::text,',' order by id::text),'UTF8')),'hex') from auth.users)<>'aadacf07d79d05f3015365bed4c8d09d6c86bde6fdea1beed5fb7b3ea4d0d258'
 or exists(select from billing_candidate.customer_sandbox_receipts where original_id=orig or transaction_id in(tx1,tx2))
 or exists(select from billing_candidate.staging_family_sandbox_claims where original_transaction_id=orig or transaction_id in(tx1,tx2))
 or exists(select from billing_candidate.lineages where original_transaction_id=orig)
 or exists(select from billing_candidate.transaction_owners where transaction_id in(tx1,tx2))
 or exists(select from pg_trigger where not tgisinternal and tgrelid in('auth.users'::regclass,'auth.sessions'::regclass,'public.family_profiles'::regclass,'billing_candidate.family_adult_eligibility'::regclass))
 or exists(select from pg_trigger tg join pg_proc p on p.oid=tg.tgfoid where not tg.tgisinternal and tg.tgrelid='public.profiles'::regclass and not (tg.tgname='prevent_closed_profile_return' and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='e873d768b592f0349ccd3a4bf0fb26f0388e95cb97f96e348ba4fc8d283a5ab4'))
 or exists(select from pg_trigger where not tgisinternal and tgrelid='public.family_account_memberships'::regclass and (tgtype & 4)<>0)
 then raise exception 'preflight_refused';end if;
 marker:='sandbox-family-qual-'||r::text;oe:='sandbox-family-'||r::text||'-owner@example.invalid';ae:='sandbox-family-'||r::text||'-adult@example.invalid';
 insert into auth.users(id,email,raw_app_meta_data,created_at) values(o,oe,jsonb_build_object('solapath_fixture',marker),t-interval '15 minutes'),(a,ae,jsonb_build_object('solapath_fixture',marker),t-interval '15 minutes'),(x,'sandbox-foreign-'||r::text||'@example.invalid','{}',t-interval '15 minutes');
 insert into public.profiles(id,display_name,memory_enabled) values(o,'Synthetic owner',false),(a,'Synthetic adult',false),(x,'Synthetic outsider',false);
 insert into auth.sessions(id,user_id,not_after) values(os,o,t+interval '1 hour'),(asid,a,t+interval '1 hour'),(xs,x,t+interval '1 hour');
 insert into public.family_profiles(id,profile_id,family_name,memory_enabled) values(fam,o,'Synthetic Sandbox scope',false);
 insert into public.family_account_memberships(id,family_profile_id,profile_id,role) values(om,fam,o,'OWNER'),(am,fam,a,'ADULT');
 insert into solapath_sandbox_family_qual.scope(run_id,marker,owner_id,adult_id,owner_email,adult_email,owner_created,adult_created,owner_session,adult_session,family_id,owner_membership,adult_membership,issued_at,expires_at,state,checkout_opens,checkout_closes)
 values(r,marker,o,a,oe,ae,t-interval '15 minutes',t-interval '15 minutes',os,asid,fam,om,am,t-interval '2 minutes',t+interval '1 hour','prepared',t-interval '1 minute',t+interval '5 minutes');
 IF solapath_sandbox_family_qual.dispatch(r,o,os,'status')->>'status'<>'denied' then raise exception 'prepared_denied';end if;passed:=array_append(passed,'prepared_denied');
 update solapath_sandbox_family_qual.scope set state='active' where run_id=r;
 IF solapath_sandbox_family_qual.dispatch(r,x,xs,'status')->>'status'<>'denied' then raise exception 'foreign_denied';end if;passed:=array_append(passed,'foreign_denied');
 IF solapath_sandbox_family_qual.dispatch(r,o,asid,'status')->>'status'<>'denied' then raise exception 'wrong_session_denied';end if;passed:=array_append(passed,'wrong_session_denied');
 IF solapath_sandbox_family_qual.dispatch(r,o,os,'begin_checkout')->>'status'<>'denied' then raise exception 'unreviewed_checkout_denied';end if;passed:=array_append(passed,'unreviewed_checkout_denied');
 insert into billing_candidate.family_adult_eligibility(membership_id,account_id,verified_at,expires_at) values(om,o,t-interval '10 minutes',t+interval '1 year');
 IF solapath_sandbox_family_qual.dispatch(r,o,os,'begin_checkout')->>'status'<>'denied' then raise exception 'one_review_denied';end if;passed:=array_append(passed,'one_review_denied');
 insert into billing_candidate.family_adult_eligibility(membership_id,account_id,verified_at,expires_at) values(am,a,t-interval '10 minutes',t+interval '1 year');
 v:=solapath_sandbox_family_qual.dispatch(r,o,os,'status');
 IF (v @> '{"status":"available","grantsAccess":false,"sandboxPlan":"free","checkoutEnabled":true,"checkoutAuthorized":false}') is not true then raise exception 'eligible_free_checkout';end if;passed:=array_append(passed,'eligible_free_checkout');
 IF v->>'runId' is distinct from r::text or v->>'accountId' is distinct from o::text or (v->>'scopeExpiresAt')::timestamptz is distinct from t+interval '1 hour' or (v->>'checkoutClosesAt')::timestamptz is distinct from t+interval '5 minutes' then raise exception 'native_scope_binding';end if;passed:=array_append(passed,'native_scope_binding');
 IF solapath_sandbox_family_qual.dispatch(r,a,asid,'begin_checkout')->>'status'<>'denied' then raise exception 'adult_checkout_denied';end if;passed:=array_append(passed,'adult_checkout_denied');
 IF solapath_sandbox_family_qual.dispatch(r,o,os,'authorize_claim')->>'status'<>'denied' then raise exception 'prelease_claim_denied';end if;passed:=array_append(passed,'prelease_claim_denied');
 v:=solapath_sandbox_family_qual.dispatch(r,o,os,'begin_checkout');
 IF (v @> '{"status":"checkout_leased","checkoutAuthorized":true,"checkoutEnabled":false,"grantsAccess":false}') is not true then raise exception 'lease_once';end if;passed:=array_append(passed,'lease_once');
 IF v->>'runId' is distinct from r::text or v->>'accountId' is distinct from o::text or (v->>'checkoutClosesAt')::timestamptz is distinct from t+interval '5 minutes' then raise exception 'native_lease_deadline';end if;passed:=array_append(passed,'native_lease_deadline');
 IF solapath_sandbox_family_qual.dispatch(r,o,os,'begin_checkout')->>'status'<>'denied' then raise exception 'lease_replay_denied';end if;passed:=array_append(passed,'lease_replay_denied');
 IF solapath_sandbox_family_qual.dispatch(r,o,os,'authorize_claim')->>'status'<>'available' then raise exception 'auth_claim_after_lease';end if;passed:=array_append(passed,'auth_claim_after_lease');
 start_at:=clock_timestamp()-interval '1 second';end_at:=clock_timestamp()+interval '3 seconds';
 p:=jsonb_build_object('environment','Sandbox','bundleId','com.rfgforge.solapath.staging','product','com.rfgforge.solapath.staging.family.monthly','account',o::text,'original',orig,'transaction',tx1,'purchased',to_char(start_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'expires',to_char(end_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'signed',to_char(start_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'invalidated',false);
 IF solapath_sandbox_family_qual.dispatch(r,o,os,'claim',p||'{"environment":"Production"}')->>'status'<>'rejected' then raise exception 'production_rejected';end if;passed:=array_append(passed,'production_rejected');
 IF solapath_sandbox_family_qual.dispatch(r,o,os,'claim',p||'{"bundleId":"com.rfgforge.solapath"}')->>'status'<>'rejected' then raise exception 'wrong_bundle_rejected';end if;passed:=array_append(passed,'wrong_bundle_rejected');
 IF solapath_sandbox_family_qual.dispatch(r,o,os,'claim',p||'{"product":"com.rfgforge.solapath.family.monthly"}')->>'status'<>'rejected' then raise exception 'wrong_product_rejected';end if;passed:=array_append(passed,'wrong_product_rejected');
 IF solapath_sandbox_family_qual.dispatch(r,o,os,'claim',p||jsonb_build_object('account',a::text))->>'status'<>'rejected' then raise exception 'wrong_account_rejected';end if;passed:=array_append(passed,'wrong_account_rejected');
 IF solapath_sandbox_family_qual.dispatch(r,o,os,'claim',p||'{"invalidated":true}')->>'status'<>'rejected' then raise exception 'invalid_initial_rejected';end if;passed:=array_append(passed,'invalid_initial_rejected');
 IF solapath_sandbox_family_qual.dispatch(r,a,asid,'claim',p)->>'status'<>'denied' then raise exception 'adult_claim_denied';end if;passed:=array_append(passed,'adult_claim_denied');
 IF solapath_sandbox_family_qual.dispatch(r,o,os,'invite')->>'status'<>'denied' then raise exception 'unpaid_invite_denied';end if;passed:=array_append(passed,'unpaid_invite_denied');
 IF solapath_sandbox_family_qual.notice_gate(r,true) then raise exception 'notice_before_first_receipt';end if;passed:=array_append(passed,'notice_before_first_receipt');
 v:=solapath_sandbox_family_qual.dispatch(r,o,os,'claim',p);
 IF (v @> '{"status":"recorded","grantsAccess":false,"sandboxPlan":"family","sandboxFeatureTier":"family","checkoutEnabled":false}') is not true then raise exception 'first_mock_receipt:%',v;end if;passed:=array_append(passed,'first_mock_receipt');
 IF solapath_sandbox_family_qual.dispatch(r,o,os,'claim',p)->>'status'<>'already_recorded' then raise exception 'idempotent_restore';end if;passed:=array_append(passed,'idempotent_restore');
 IF solapath_sandbox_family_qual.dispatch(r,o,os,'claim',p||jsonb_build_object('original','999999999999999999999999999980'))->>'status'<>'conflict' then raise exception 'wrong_lineage_conflict';end if;passed:=array_append(passed,'wrong_lineage_conflict');
 v:=solapath_sandbox_family_qual.dispatch(r,o,os,'invite');
 IF (v @> '{"status":"invited","testSeat":"pending","grantsAccess":false}') is not true then raise exception 'seat_pending';end if;passed:=array_append(passed,'seat_pending');
 v:=solapath_sandbox_family_qual.dispatch(r,a,asid,'status');
 IF (v @> '{"sandboxPlan":"free","sandboxFeatureTier":"free","testSeat":"pending","grantsAccess":false}') is not true then raise exception 'pending_no_tier';end if;passed:=array_append(passed,'pending_no_tier');
 IF solapath_sandbox_family_qual.dispatch(r,x,xs,'accept')->>'status'<>'denied' then raise exception 'foreign_accept_denied';end if;passed:=array_append(passed,'foreign_accept_denied');
 IF solapath_sandbox_family_qual.dispatch(r,o,os,'accept')->>'status'<>'denied' then raise exception 'owner_accept_denied';end if;passed:=array_append(passed,'owner_accept_denied');
 v:=solapath_sandbox_family_qual.dispatch(r,a,asid,'accept');
 IF (v @> '{"status":"accepted","sandboxPlan":"free","sandboxFeatureTier":"personal_plus","testSeat":"accepted","grantsAccess":false}') is not true then raise exception 'adult_seat_diagnostic';end if;passed:=array_append(passed,'adult_seat_diagnostic');
 IF solapath_sandbox_family_qual.dispatch(r,a,asid,'accept')->>'status'<>'denied' then raise exception 'accept_replay_denied';end if;passed:=array_append(passed,'accept_replay_denied');
 perform pg_sleep(greatest(0,extract(epoch from end_at-clock_timestamp()))+0.05);
 v:=solapath_sandbox_family_qual.dispatch(r,a,asid,'status');
 IF (v @> '{"sandboxPlan":"free","sandboxFeatureTier":"free","testSeat":"inactive","grantsAccess":false}') is not true then raise exception 'natural_expiry_downgrade';end if;passed:=array_append(passed,'natural_expiry_downgrade');
 p2:=p||jsonb_build_object('transaction',tx2,'purchased',to_char(end_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'expires',to_char((end_at+interval '5 minutes') at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),'signed',to_char(end_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'));
 IF solapath_sandbox_family_qual.dispatch(r,o,os,'claim',p2||jsonb_build_object('purchased',to_char((end_at-interval '1 second') at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')))->>'status'<>'rejected' then raise exception 'overlap_rejected';end if;passed:=array_append(passed,'overlap_rejected');
 IF solapath_sandbox_family_qual.apply_notice(r,notice_id,'DID_RENEW',clock_timestamp(),p2,repeat('a',64))<>'denied' then raise exception 'notice_without_allocation';end if;passed:=array_append(passed,'notice_without_allocation');
 IF not solapath_sandbox_family_qual.notice_gate(r,true) then raise exception 'notice_allocate_after_first_claim';end if;passed:=array_append(passed,'notice_allocate_after_first_claim');
 notice_time:=clock_timestamp();
 IF solapath_sandbox_family_qual.apply_notice(r,notice_id,'DID_RENEW',notice_time,p2||jsonb_build_object('account',a::text),repeat('a',64))<>'rejected' then raise exception 'notice_wrong_actor';end if;passed:=array_append(passed,'notice_wrong_actor');
 IF solapath_sandbox_family_qual.apply_notice(r,notice_id,'DID_RENEW',notice_time,p2||jsonb_build_object('purchased',to_char((end_at-interval '1 second') at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')),repeat('a',64))<>'rejected' then raise exception 'notice_overlap';end if;passed:=array_append(passed,'notice_overlap');
 IF solapath_sandbox_family_qual.apply_notice(r,notice_id,'DID_RENEW',notice_time,p2,repeat('a',64))<>'recorded' then raise exception 'notice_contiguous_renewal';end if;passed:=array_append(passed,'notice_contiguous_renewal');
 IF solapath_sandbox_family_qual.apply_notice(r,notice_id,'DID_RENEW',notice_time,p2,repeat('a',64))<>'duplicate' then raise exception 'notice_idempotent';end if;passed:=array_append(passed,'notice_idempotent');
 IF solapath_sandbox_family_qual.apply_notice(r,notice_id,'DID_RENEW',notice_time,p2,repeat('b',64))<>'conflict' then raise exception 'notice_conflicting_replay';end if;passed:=array_append(passed,'notice_conflicting_replay');
 IF solapath_sandbox_family_qual.dispatch(r,o,os,'claim',p2)->>'status'<>'already_recorded' then raise exception 'notice_manual_claim_idempotent';end if;passed:=array_append(passed,'notice_manual_claim_idempotent');
 IF solapath_sandbox_family_qual.apply_notice(r,gen_random_uuid(),'DID_FAIL_TO_RENEW',clock_timestamp(),p2,repeat('c',64))<>'recorded' then raise exception 'notice_failed_renewal_observation';end if;passed:=array_append(passed,'notice_failed_renewal_observation');
 IF solapath_sandbox_family_qual.dispatch(r,o,os,'status')->>'sandboxPlan'<>'family' then raise exception 'notice_no_early_paid_cutoff';end if;passed:=array_append(passed,'notice_no_early_paid_cutoff');
 IF solapath_sandbox_family_qual.apply_notice(r,refund_id,'REFUND',clock_timestamp(),p2,repeat('d',64))<>'rejected' then raise exception 'notice_unsigned_terminal_rejected';end if;passed:=array_append(passed,'notice_unsigned_terminal_rejected');
 v:=solapath_sandbox_family_qual.dispatch(r,a,asid,'status');
 IF (v @> '{"sandboxFeatureTier":"personal_plus","testSeat":"accepted","grantsAccess":false}') is not true then raise exception 'renewal_reactivates_diagnostic';end if;passed:=array_append(passed,'renewal_reactivates_diagnostic');
 -- Simulated independent review replacement: new verified_at cannot resurrect an old seat.
 update billing_candidate.family_adult_eligibility set verified_at=t-interval '5 minutes' where membership_id=am;
 v:=solapath_sandbox_family_qual.dispatch(r,a,asid,'status');
 IF (v @> '{"sandboxFeatureTier":"free","testSeat":"revoked","grantsAccess":false}') is not true then raise exception 'review_replacement_revokes_seat';end if;passed:=array_append(passed,'review_replacement_revokes_seat');
 IF solapath_sandbox_family_qual.dispatch(r,o,os,'invite')->>'status'<>'denied' then raise exception 'revoked_seat_cannot_reinvite';end if;passed:=array_append(passed,'revoked_seat_cannot_reinvite');
 IF solapath_sandbox_family_qual.apply_notice(r,refund_id,'REFUND',clock_timestamp(),p2||'{"invalidated":true}',repeat('d',64))<>'recorded' then raise exception 'notice_refund_terminal';end if;passed:=array_append(passed,'notice_refund_terminal');
 v:=solapath_sandbox_family_qual.dispatch(r,o,os,'claim',p2||'{"invalidated":true}');
 IF (v @> '{"status":"already_recorded","sandboxPlan":"free","grantsAccess":false}') is not true then raise exception 'receipt_revocation';end if;passed:=array_append(passed,'receipt_revocation');
 v:=solapath_sandbox_family_qual.dispatch(r,o,os,'claim',p2);
 IF (v @> '{"status":"already_recorded","sandboxPlan":"free","grantsAccess":false}') is not true then raise exception 'no_terminal_resurrection';end if;passed:=array_append(passed,'no_terminal_resurrection');
 FOR i in 1..11 LOOP
  IF solapath_sandbox_family_qual.dispatch(r,o,os,'authorize_claim')->>'status'<>'available' then raise exception 'bounded_verification_attempts';end if;
 END LOOP;
 IF solapath_sandbox_family_qual.dispatch(r,o,os,'authorize_claim')->>'status'<>'denied' then raise exception 'verification_budget_denied';end if;passed:=array_append(passed,'verification_budget_denied');
 FOR i in 1..23 LOOP IF not solapath_sandbox_family_qual.notice_gate(r,true) then raise exception 'notice_budget_short';end if;END LOOP;
 IF solapath_sandbox_family_qual.notice_gate(r,true) then raise exception 'notice_budget_exceeded';end if;passed:=array_append(passed,'notice_budget_exceeded');
 update auth.sessions set not_after=t-interval '1 minute' where id=os;
 IF solapath_sandbox_family_qual.dispatch(r,o,os,'status')->>'status'<>'denied' then raise exception 'expired_session_denied';end if;passed:=array_append(passed,'expired_session_denied');
 IF not solapath_sandbox_family_qual.notice_gate(r,false) then raise exception 'notice_independent_of_device_session';end if;passed:=array_append(passed,'notice_independent_of_device_session');
 update solapath_sandbox_family_qual.scope set state='closed' where run_id=r;
 IF solapath_sandbox_family_qual.notice_gate(r,false) then raise exception 'notice_closed_scope';end if;passed:=array_append(passed,'notice_closed_scope');
 IF solapath_sandbox_family_qual.dispatch(r,a,asid,'status')->>'status'<>'denied' then raise exception 'closed_scope_denied';end if;passed:=array_append(passed,'closed_scope_denied');
 IF exists(select from billing_candidate.lineages where original_transaction_id=orig) or exists(select from billing_candidate.customer_sandbox_receipts where original_id=orig) or exists(select from billing_candidate.family_seats where family_id=fam) or public.billing_release_enabled() is distinct from false then raise exception 'no_cross_ledger';end if;passed:=array_append(passed,'no_cross_ledger');
 IF has_schema_privilege('anon','solapath_sandbox_family_qual','USAGE') or has_schema_privilege('authenticated','solapath_sandbox_family_qual','USAGE') or has_schema_privilege('service_role','solapath_sandbox_family_qual','USAGE')
 or has_function_privilege('authenticated','solapath_sandbox_family_qual.dispatch(uuid,uuid,uuid,text,jsonb)'::regprocedure,'EXECUTE') then raise exception 'private_acl';end if;passed:=array_append(passed,'private_acl');
 perform set_config('solapath.sandbox_qa',to_json(passed)::text,true);
end $qa$;
select current_setting('solapath.sandbox_qa')::jsonb as passed;
