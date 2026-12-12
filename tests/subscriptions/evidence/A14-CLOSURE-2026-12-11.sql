BEGIN READ ONLY;
SET LOCAL statement_timeout='15s';
SET LOCAL lock_timeout='3s';
SELECT jsonb_build_object(
 'schema_version',1,'scope','a14_final_cleanup_verification','checked_at_utc',clock_timestamp(),
 'named_disposable_accounts',jsonb_build_object(
  'applicant_exists',EXISTS(SELECT 1 FROM auth.users WHERE email='solapath-qualification-v2-a14-applicant-dec11@example.invalid'),
  'reviewer_exists',EXISTS(SELECT 1 FROM auth.users WHERE email='solapath-qualification-v2-a14-reviewer-dec11@example.invalid')),
 'counts',jsonb_build_object(
  'auth_users',(SELECT count(*) FROM auth.users),
  'identities',(SELECT count(*) FROM auth.identities),
  'auth_sessions',(SELECT count(*) FROM auth.sessions),
  'refresh_tokens',(SELECT count(*) FROM auth.refresh_tokens),
  'refresh_tokens_not_confirmed_revoked',(SELECT count(*) FROM auth.refresh_tokens WHERE revoked IS DISTINCT FROM TRUE),
  'mfa_factors',(SELECT count(*) FROM auth.mfa_factors),
  'mfa_challenges',(SELECT count(*) FROM auth.mfa_challenges),
  'one_time_tokens',(SELECT count(*) FROM auth.one_time_tokens),
  'profiles',(SELECT count(*) FROM public.profiles),
  'households',(SELECT count(*) FROM public.family_profiles),
  'memberships',(SELECT count(*) FROM public.family_account_memberships),
  'registry_rows',(SELECT count(*) FROM private.app_admins),
  'review_requests',(SELECT count(*) FROM billing_candidate.adult_review_requests),
  'review_audits',(SELECT count(*) FROM billing_candidate.adult_review_audit),
  'eligibility_rows',(SELECT count(*) FROM billing_candidate.family_adult_eligibility),
  'family_seats',(SELECT count(*) FROM billing_candidate.family_seats),
  'daily_usage',(SELECT count(*) FROM billing_candidate.daily_usage),
  'family_members',(SELECT count(*) FROM public.family_members),
  'family_walks',(SELECT count(*) FROM public.family_walks),
  'family_invitations',(SELECT count(*) FROM public.family_invitations),
  'storage_objects',(SELECT count(*) FROM storage.objects)),
 'release_controls',jsonb_build_object(
  'billing',public.billing_release_enabled(),
  'purchase_binding',(SELECT enabled FROM billing_candidate.purchase_binding_config WHERE singleton),
  'feature_enforcement',(SELECT enabled FROM billing_candidate.feature_enforcement_config WHERE singleton),
  'grace',(SELECT enabled FROM billing_candidate.grace_config WHERE singleton))
) AS verification;
ROLLBACK;
