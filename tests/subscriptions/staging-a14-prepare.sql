-- Trusted operator fixture setup, ONLY project axlfbhiedcrefyffmfvs.
-- Users/passwords must already exist through supported Supabase Auth controls.
-- No Auth writes, fake sessions, eligibility grant, billing or configuration change.
BEGIN;
SET LOCAL statement_timeout='15s';
SET LOCAL lock_timeout='3s';
DO $prepare_a14$
BEGIN
 IF (SELECT count(*) FROM auth.users)<>2 OR
  (SELECT count(*) FROM auth.users WHERE email IN
   ('solapath-qualification-v2-a14-applicant-dec11@example.invalid',
    'solapath-qualification-v2-a14-reviewer-dec11@example.invalid')
   AND email_confirmed_at IS NOT NULL AND deleted_at IS NULL
   AND (banned_until IS NULL OR banned_until<=statement_timestamp())
   AND last_sign_in_at IS NULL)<>2
 THEN RAISE EXCEPTION 'expected_two_fresh_confirmed_fixtures'; END IF;
 IF (SELECT count(*) FROM auth.sessions)<>0 OR (SELECT count(*) FROM auth.refresh_tokens)<>0
  OR (SELECT count(*) FROM auth.mfa_factors)<>0
  OR (SELECT count(*) FROM public.profiles)<>0
  OR (SELECT count(*) FROM public.family_profiles)<>0
  OR (SELECT count(*) FROM public.family_account_memberships)<>0
  OR (SELECT count(*) FROM private.app_admins)<>0
  OR (SELECT count(*) FROM billing_candidate.adult_review_requests)<>0
  OR (SELECT count(*) FROM billing_candidate.adult_review_audit)<>0
  OR (SELECT count(*) FROM billing_candidate.family_adult_eligibility)<>0
 THEN RAISE EXCEPTION 'existing_a14_state_requires_review'; END IF;
 IF public.billing_release_enabled() IS DISTINCT FROM FALSE
  OR (SELECT enabled FROM billing_candidate.purchase_binding_config WHERE singleton) IS DISTINCT FROM FALSE
  OR (SELECT enabled FROM billing_candidate.feature_enforcement_config WHERE singleton) IS DISTINCT FROM FALSE
  OR (SELECT enabled FROM billing_candidate.grace_config WHERE singleton) IS DISTINCT FROM FALSE
 THEN RAISE EXCEPTION 'release_controls_not_disabled'; END IF;
 IF EXISTS(SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgrelid IN
  ('public.profiles'::regclass,'public.family_profiles'::regclass,
   'public.family_account_memberships'::regclass,'private.app_admins'::regclass))
 THEN RAISE EXCEPTION 'unexpected_fixture_trigger'; END IF;
 INSERT INTO public.profiles(id,display_name,memory_enabled,ai_processing_consent)
 SELECT id,CASE WHEN email='solapath-qualification-v2-a14-applicant-dec11@example.invalid'
  THEN 'A14 disposable applicant' ELSE 'A14 disposable reviewer' END,FALSE,FALSE
 FROM auth.users;
 INSERT INTO public.family_profiles(profile_id,family_name,memory_enabled)
 SELECT id,CASE WHEN email='solapath-qualification-v2-a14-applicant-dec11@example.invalid'
  THEN 'A14 applicant fixture' ELSE 'A14 reviewer self-review fixture' END,FALSE
 FROM auth.users;
 INSERT INTO public.family_account_memberships(family_profile_id,profile_id,role)
 SELECT id,profile_id,'OWNER' FROM public.family_profiles;
 INSERT INTO private.app_admins(profile_id,role,active)
 SELECT id,'APP_OWNER',TRUE FROM auth.users
 WHERE email='solapath-qualification-v2-a14-reviewer-dec11@example.invalid';
END $prepare_a14$;
SELECT (SELECT count(*) FROM public.profiles) AS profiles,
 (SELECT count(*) FROM public.family_profiles) AS households,
 (SELECT count(*) FROM public.family_account_memberships) AS memberships,
 (SELECT count(*) FROM private.app_admins WHERE active AND role='APP_OWNER') AS reviewers,
 (SELECT count(*) FROM billing_candidate.family_adult_eligibility) AS eligibility,
 (SELECT count(*) FROM billing_candidate.adult_review_audit) AS review_audits,
 public.billing_release_enabled() AS billing_enabled;
COMMIT;
