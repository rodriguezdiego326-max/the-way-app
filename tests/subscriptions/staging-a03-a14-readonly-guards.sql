-- SOLAPATH A-03/A-14 bounded SQL regression, hosted staging ONLY.
-- Operator MUST select project axlfbhiedcrefyffmfvs explicitly.
-- These are synthetic claim checks, NOT authenticated JWT/real AAL evidence.
-- Never run against production. Nothing persists; the transaction rolls back.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
SET LOCAL lock_timeout = '3s';
SET LOCAL row_security = off;
DO $a03_a14$
DECLARE
  fake_user constant uuid := '71000000-0000-4000-8000-000000000001';
  fake_session constant uuid := '71000000-0000-4000-8000-000000000002';
  fake_membership constant uuid := '71000000-0000-4000-8000-000000000003';
  outcome text;
  aal text;
  review_body text;
BEGIN
  IF (SELECT count(*) FROM auth.users) <> 0
    OR (SELECT count(*) FROM auth.sessions) <> 0
    OR (SELECT count(*) FROM auth.identities) <> 0
    OR (SELECT count(*) FROM auth.refresh_tokens) <> 0
    OR (SELECT count(*) FROM auth.mfa_factors) <> 0
    OR (SELECT count(*) FROM private.app_admins) <> 0
    OR (SELECT count(*) FROM billing_candidate.adult_review_requests) <> 0
    OR (SELECT count(*) FROM billing_candidate.family_adult_eligibility) <> 0
    OR (SELECT count(*) FROM billing_candidate.adult_review_audit) <> 0
  THEN RAISE EXCEPTION 'staging_not_empty_abort'; END IF;
  IF public.billing_release_enabled() IS DISTINCT FROM FALSE
    OR (SELECT enabled FROM billing_candidate.purchase_binding_config WHERE singleton) IS DISTINCT FROM FALSE
    OR (SELECT enabled FROM billing_candidate.feature_enforcement_config WHERE singleton) IS DISTINCT FROM FALSE
    OR (SELECT enabled FROM billing_candidate.grace_config WHERE singleton) IS DISTINCT FROM FALSE
  THEN RAISE EXCEPTION 'release_controls_not_off_abort'; END IF;
  IF has_function_privilege('authenticated','public.billing_check_active_session(uuid,uuid)','EXECUTE')
    OR has_function_privilege('anon','public.billing_check_active_session(uuid,uuid)','EXECUTE')
    OR NOT has_function_privilege('service_role','public.billing_check_active_session(uuid,uuid)','EXECUTE')
  THEN RAISE EXCEPTION 'session_bridge_grant_regression'; END IF;
  SELECT pg_get_functiondef('private.billing_review_adult(uuid,text,boolean)'::regprocedure) INTO review_body;
  IF position('p_independent_check is distinct from true' IN review_body) = 0
    OR position('req.account_id=actor' IN review_body) = 0
    OR position('perform private.require_app_owner()' IN review_body) = 0
  THEN RAISE EXCEPTION 'deployed_adult_review_protection_changed'; END IF;
  IF public.billing_check_active_session(fake_user,fake_session) IS DISTINCT FROM FALSE
  THEN RAISE EXCEPTION 'nonexistent_session_was_allowed'; END IF;
  PERFORM set_config('solapath.a03_guard','PASS_missing_session_rejected',true);
  PERFORM set_config('solapath.a14_static','PASS_independence_self_approval_guards_present',true);
  FOREACH aal IN ARRAY ARRAY['aal1','aal2'] LOOP
    PERFORM set_config('request.jwt.claims',
      jsonb_build_object('sub',fake_user::text,'session_id',fake_session::text,'role','authenticated','aal',aal,'user_metadata',jsonb_build_object('role','APP_OWNER'))::text,true);
    IF public.get_app_admin_role() IS NOT NULL THEN RAISE EXCEPTION 'untrusted_metadata_became_app_owner'; END IF;
    BEGIN
      PERFORM private.require_app_owner();
      RAISE EXCEPTION 'fake_claims_passed_owner_gate';
    EXCEPTION WHEN SQLSTATE '42501' THEN
      GET STACKED DIAGNOSTICS outcome = MESSAGE_TEXT;
      IF outcome <> 'app_owner_required' THEN RAISE EXCEPTION 'unexpected_owner_denial'; END IF;
    END;
    BEGIN
      PERFORM private.billing_pending_adult_reviews();
      RAISE EXCEPTION 'fake_claims_passed_active_session_gate';
    EXCEPTION WHEN SQLSTATE '42501' THEN
      GET STACKED DIAGNOSTICS outcome = MESSAGE_TEXT;
      IF outcome <> 'active_session_required' THEN RAISE EXCEPTION 'unexpected_session_denial'; END IF;
    END;
    BEGIN
      PERFORM private.billing_review_adult(fake_membership,'approved',TRUE);
      RAISE EXCEPTION 'fake_claims_allowed_adult_review';
    EXCEPTION WHEN SQLSTATE '42501' THEN
      GET STACKED DIAGNOSTICS outcome = MESSAGE_TEXT;
      IF outcome <> 'active_session_required' THEN RAISE EXCEPTION 'unexpected_review_denial'; END IF;
    END;
    PERFORM set_config('solapath.a14_'||aal,'PASS_no_owner_or_session_bypass',true);
  END LOOP;
END $a03_a14$;
SELECT current_setting('solapath.a03_guard',true) AS a03_missing_session,
       current_setting('solapath.a14_aal1',true) AS a14_synthetic_aal1,
       current_setting('solapath.a14_aal2',true) AS a14_synthetic_aal2,
       current_setting('solapath.a14_static',true) AS a14_static_source_checks,
       public.billing_release_enabled() AS billing_release_enabled,
       (SELECT count(*) FROM auth.users) AS users,
       (SELECT count(*) FROM auth.sessions) AS sessions,
       (SELECT count(*) FROM billing_candidate.family_adult_eligibility) AS eligibility_rows;
ROLLBACK;
