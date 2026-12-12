-- Read-only V2 source/ACL and fixture inventory. Select project
-- axlfbhiedcrefyffmfvs explicitly. Never execute against production.
-- This does not exercise real bearer authorization or grant a role.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
SET LOCAL lock_timeout = '3s';
WITH functions AS (
 SELECT n.nspname AS schema,p.proname AS name,
  p.oid::regprocedure::text AS signature,
  encode(sha256(convert_to(btrim(p.prosrc,E' \n\r\t'),'UTF8')),'hex') AS body_sha256,
  p.prosecdef AS security_definer,p.provolatile AS volatility,
  p.proconfig AS configuration,pg_get_userbyid(p.proowner) AS owner,
  has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
  has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
  has_function_privilege('service_role',p.oid,'EXECUTE') AS service_execute,
  EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
   WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_execute
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE (n.nspname='public' AND p.proname IN (
  'get_app_admin_role','billing_check_active_session','request_family_adult_review',
  'review_family_adult_eligibility','withdraw_family_adult_review',
  'get_my_family_adult_review','list_pending_family_adult_reviews',
  'accept_family_invitation','create_family_invitation','create_family_profile',
  'get_family_account_summaries','leave_family','preview_family_invitation',
  'remove_family_adult','revoke_family_invitation'))
 OR (n.nspname='private' AND p.proname IN (
  'require_app_owner','billing_require_active_actor','billing_request_adult_review',
  'billing_review_adult','billing_withdraw_adult_review',
  'billing_my_adult_review','billing_pending_adult_reviews'))
 OR (n.nspname='billing_candidate' AND p.proname='check_active_session')
), protected_tables AS (
 SELECT n.nspname AS schema,c.relname AS name,c.relrowsecurity AS rls_enabled,
  has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') AS anon_data_access,
  has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE') AS authenticated_data_access,
  has_table_privilege('service_role',c.oid,'SELECT,INSERT,UPDATE,DELETE') AS service_data_access
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE (n.nspname='private' AND c.relname='app_admins') OR
  (n.nspname='billing_candidate' AND c.relname IN
   ('adult_review_requests','adult_review_audit','family_adult_eligibility'))
)
SELECT jsonb_build_object(
 'checked_at_utc',clock_timestamp(),
 'functions',(SELECT jsonb_agg(to_jsonb(f) ORDER BY schema,name) FROM functions f),
 'protected_tables',(SELECT jsonb_agg(to_jsonb(t) ORDER BY schema,name) FROM protected_tables t),
 'inventory',jsonb_build_object(
  'auth_users',(SELECT count(*) FROM auth.users),
  'auth_sessions',(SELECT count(*) FROM auth.sessions),
  'auth_identities',(SELECT count(*) FROM auth.identities),
  'auth_refresh_tokens',(SELECT count(*) FROM auth.refresh_tokens),
  'mfa_factors',(SELECT count(*) FROM auth.mfa_factors),
  'verified_totp_factors',(SELECT count(*) FROM auth.mfa_factors WHERE status='verified' AND factor_type='totp'),
  'active_app_owners',(SELECT count(*) FROM private.app_admins WHERE active AND role='APP_OWNER'),
  'app_administrators',(SELECT count(*) FROM private.app_admins),
  'household_memberships',(SELECT count(*) FROM public.family_account_memberships),
  'review_requests',(SELECT count(*) FROM billing_candidate.adult_review_requests),
  'review_audits',(SELECT count(*) FROM billing_candidate.adult_review_audit),
  'eligibility_rows',(SELECT count(*) FROM billing_candidate.family_adult_eligibility)),
 'release_controls',jsonb_build_object(
  'billing',public.billing_release_enabled(),
  'purchase_binding',(SELECT enabled FROM billing_candidate.purchase_binding_config WHERE singleton),
  'feature_enforcement',(SELECT enabled FROM billing_candidate.feature_enforcement_config WHERE singleton),
  'grace',(SELECT enabled FROM billing_candidate.grace_config WHERE singleton))
) AS readiness;
ROLLBACK;
