-- Read-only independent fixture inventory. ONLY axlfbhiedcrefyffmfvs.
-- Never select passwords, bearer/refresh values, MFA secrets, or user UUIDs.
-- Counts alone cannot qualify A-14: also review the genuine runner receipt.
BEGIN READ ONLY;
SET LOCAL statement_timeout='15s';
SET LOCAL lock_timeout='3s';
WITH expected(alias,email) AS (VALUES
 ('applicant','solapath-qualification-v2-a14-applicant-dec11@example.invalid'),
 ('reviewer','solapath-qualification-v2-a14-reviewer-dec11@example.invalid')
), fixtures AS (
 SELECT e.alias,u.id,u.email_confirmed_at,u.last_sign_in_at,u.banned_until,u.deleted_at
 FROM expected e LEFT JOIN auth.users u ON u.email=e.email
), observations AS (
 SELECT f.alias,f.id IS NOT NULL AS exists,
  f.email_confirmed_at IS NOT NULL AS confirmed,
  f.id IS NOT NULL AND f.deleted_at IS NULL AND
   (f.banned_until IS NULL OR f.banned_until<=statement_timestamp()) AS active,
  f.last_sign_in_at IS NULL AS never_signed_in,
  (SELECT count(*) FROM public.profiles p WHERE p.id=f.id
   AND p.memory_enabled=FALSE AND p.ai_processing_consent=FALSE) AS private_profiles,
  (SELECT count(*) FROM public.family_profiles h WHERE h.profile_id=f.id AND h.memory_enabled=FALSE) AS private_households,
  (SELECT count(*) FROM public.family_account_memberships m JOIN public.family_profiles h ON h.id=m.family_profile_id
   WHERE m.profile_id=f.id AND h.profile_id=f.id AND m.role='OWNER') AS own_memberships,
  (SELECT count(*) FROM private.app_admins a WHERE a.profile_id=f.id) AS registry_rows,
  (SELECT count(*) FROM private.app_admins a WHERE a.profile_id=f.id AND a.role='APP_OWNER' AND a.active) AS active_owner_rows,
  (SELECT count(*) FROM auth.sessions s WHERE s.user_id=f.id) AS sessions,
  (SELECT count(*) FROM auth.mfa_factors m WHERE m.user_id=f.id AND m.factor_type='totp' AND m.status='verified') AS verified_totp,
  (SELECT count(*) FROM billing_candidate.adult_review_requests r JOIN public.family_account_memberships m ON m.id=r.membership_id
   WHERE r.account_id=f.id AND m.profile_id=f.id AND r.state='pending' AND r.reviewer_id IS NULL AND r.reviewed_at IS NULL) AS own_pending_requests
 FROM fixtures f
)
SELECT jsonb_build_object(
 'schema_version',1,'checked_at_utc',clock_timestamp(),'scope','read_only_a14_inventory',
 'fixtures',(SELECT jsonb_agg(to_jsonb(o) ORDER BY alias) FROM observations o),
 'counts',jsonb_build_object(
  'auth_users',(SELECT count(*) FROM auth.users),
  'profiles',(SELECT count(*) FROM public.profiles),
  'households',(SELECT count(*) FROM public.family_profiles),
  'memberships',(SELECT count(*) FROM public.family_account_memberships),
  'registry_rows',(SELECT count(*) FROM private.app_admins),
  'active_app_owners',(SELECT count(*) FROM private.app_admins WHERE active AND role='APP_OWNER'),
  'auth_sessions',(SELECT count(*) FROM auth.sessions),
  'unrevoked_refresh_tokens',(SELECT count(*) FROM auth.refresh_tokens WHERE revoked=FALSE),
  'mfa_factors',(SELECT count(*) FROM auth.mfa_factors),
  'verified_totp_factors',(SELECT count(*) FROM auth.mfa_factors WHERE status='verified' AND factor_type='totp'),
  'review_requests',(SELECT count(*) FROM billing_candidate.adult_review_requests),
  'review_audits',(SELECT count(*) FROM billing_candidate.adult_review_audit),
  'eligibility_rows',(SELECT count(*) FROM billing_candidate.family_adult_eligibility),
  'family_seats',(SELECT count(*) FROM billing_candidate.family_seats)),
 'release_controls',jsonb_build_object(
  'billing',public.billing_release_enabled(),
  'purchase_binding',(SELECT enabled FROM billing_candidate.purchase_binding_config WHERE singleton),
  'feature_enforcement',(SELECT enabled FROM billing_candidate.feature_enforcement_config WHERE singleton),
  'grace',(SELECT enabled FROM billing_candidate.grace_config WHERE singleton))
) AS inventory;
ROLLBACK;
