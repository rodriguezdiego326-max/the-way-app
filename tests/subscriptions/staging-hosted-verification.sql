-- Read-only checks for the reviewed minimal prerequisite + candidate14 schema.
-- Hosted operator: execute ONLY with project_id=axlfbhiedcrefyffmfvs.
-- PostgreSQL's database name does not identify a Supabase project; target binding
-- must be checked by the caller. Never run against tmdozaxdvammarxsxjai.
-- The caller MUST stop on the first SQL error (psql -X -v ON_ERROR_STOP=1,
-- or an API that rejects the entire batch). Never accept the final result if
-- any earlier statement errored; continuing after ROLLBACK can hide a failure.
-- This file does not qualify HTTP Auth, MFA, Apple verification, full-app
-- deletion/export, Library rights, or a backup/restore. No flags are enabled.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '20s';
SET LOCAL lock_timeout = '3s';

DO $verify$
DECLARE
  object_name text;
  role_name text;
  object_oid oid;
  item record;
  scheduled_jobs boolean;
BEGIN
  FOREACH object_name IN ARRAY ARRAY[
    'public.profiles', 'public.family_profiles', 'public.family_members',
    'public.family_walks', 'public.family_account_memberships',
    'public.family_invitations', 'private.app_admins',
    'billing_candidate.lineages', 'billing_candidate.observations',
    'billing_candidate.transaction_owners', 'billing_candidate.notification_inbox',
    'billing_candidate.refresh_jobs', 'billing_candidate.grace_config',
    'billing_candidate.grace_evidence', 'billing_candidate.purchase_binding_config',
    'billing_candidate.family_adult_eligibility', 'billing_candidate.family_seats',
    'billing_candidate.notification_review', 'billing_candidate.usage_limits',
    'billing_candidate.daily_usage', 'billing_candidate.feature_enforcement_config',
    'billing_candidate.adult_review_requests', 'billing_candidate.adult_review_audit'
  ] LOOP
    object_oid := to_regclass(object_name);
    IF object_oid IS NULL OR NOT EXISTS (
      SELECT 1 FROM pg_class WHERE oid = object_oid AND relkind = 'r' AND relrowsecurity
    ) THEN
      RAISE EXCEPTION 'Expected RLS-protected table is missing or unsafe: %', object_name;
    END IF;
    IF object_name LIKE 'public.%' AND has_table_privilege('anon',object_oid,'SELECT,INSERT,UPDATE,DELETE') THEN
      RAISE EXCEPTION 'Anonymous access to a private foundation table: %',object_name;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='billing_candidate' AND c.relkind='r') <> 16 THEN
    RAISE EXCEPTION 'Candidate table inventory differs from reviewed candidate14';
  END IF;

  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=role_name AND NOT rolbypassrls AND NOT rolsuper)
      OR has_schema_privilege(role_name, 'billing_candidate', 'USAGE') THEN
      RAISE EXCEPTION 'Client role or candidate schema privilege is unsafe: %', role_name;
    END IF;
    IF has_table_privilege(role_name, 'private.app_admins', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
      RAISE EXCEPTION 'Private owner table is directly accessible: %', role_name;
    END IF;
  END LOOP;
  IF NOT has_schema_privilege('service_role', 'billing_candidate', 'USAGE') THEN
    RAISE EXCEPTION 'Trusted service schema usage is missing';
  END IF;
  FOR item IN SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='billing_candidate' AND c.relkind IN ('r','v') LOOP
    FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF has_table_privilege(role_name, item.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        OR has_any_column_privilege(role_name, item.oid, 'SELECT,INSERT,UPDATE,REFERENCES') THEN
        RAISE EXCEPTION 'Direct candidate relation access is not allowed: %', role_name;
      END IF;
    END LOOP;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_class
    WHERE oid=to_regclass('billing_candidate.family_membership_authoritative')
      AND relkind='v' AND reloptions @> ARRAY['security_invoker=true']) THEN
    RAISE EXCEPTION 'Authoritative family view must use invoker security';
  END IF;

  FOREACH object_name IN ARRAY ARRAY[
    'public.billing_release_enabled()', 'public.billing_check_active_session(uuid,uuid)',
    'public.billing_resolve_purchaser(uuid)', 'public.billing_reserve_ask(uuid,boolean,boolean,boolean)',
    'public.billing_list_family_seats(uuid)', 'public.billing_claim_notification()',
    'public.billing_claim_refresh()', 'public.billing_enqueue_refresh()'
  ] LOOP
    IF to_regprocedure(object_name) IS NULL THEN
      RAISE EXCEPTION 'Required trusted bridge is missing: %', object_name;
    END IF;
  END LOOP;
  FOR item IN SELECT p.oid, p.prosecdef FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND left(p.proname,8)='billing_' LOOP
    IF item.prosecdef OR has_function_privilege('anon',item.oid,'EXECUTE')
      OR has_function_privilege('authenticated',item.oid,'EXECUTE')
      OR NOT has_function_privilege('service_role',item.oid,'EXECUTE') THEN
      RAISE EXCEPTION 'Service bridge invoker/execute contract failed';
    END IF;
  END LOOP;
  FOREACH object_name IN ARRAY ARRAY[
    'public.request_family_adult_review(uuid)',
    'public.review_family_adult_eligibility(uuid,text,boolean)',
    'public.withdraw_family_adult_review(uuid)',
    'public.get_my_family_adult_review()', 'public.list_pending_family_adult_reviews()'
  ] LOOP
    object_oid := to_regprocedure(object_name);
    IF object_oid IS NULL OR (SELECT prosecdef FROM pg_proc WHERE oid=object_oid)
      OR has_function_privilege('anon',object_oid,'EXECUTE')
      OR has_function_privilege('service_role',object_oid,'EXECUTE')
      OR NOT has_function_privilege('authenticated',object_oid,'EXECUTE') THEN
      RAISE EXCEPTION 'Authenticated review bridge contract failed: %', object_name;
    END IF;
  END LOOP;

  IF (SELECT count(*) FROM billing_candidate.purchase_binding_config WHERE singleton AND enabled=false) <> 1
    OR (SELECT count(*) FROM billing_candidate.feature_enforcement_config WHERE singleton AND enabled=false) <> 1
    OR (SELECT count(*) FROM billing_candidate.grace_config WHERE singleton AND enabled=false) <> 1 THEN
    RAISE EXCEPTION 'Required billing/enforcement/grace controls are not OFF';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.family_members'::regclass
      AND polname='billing_family_new_child' AND polcmd='a' AND NOT polpermissive)
    OR NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.family_walks'::regclass
      AND polname='billing_family_new_walk' AND polcmd='a' AND NOT polpermissive) THEN
    RAISE EXCEPTION 'Restrictive family INSERT policies are missing';
  END IF;
  -- This is a bounded inventory tripwire, not a replacement for source review
  -- or pre-migration network containment. Never inspect Vault/secret values.
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname IN ('public','private','billing_candidate') AND p.prokind='f'
      AND (p.prosrc LIKE '%tmdozaxdvammarxsxjai%' OR p.prosrc ~* '(net[.]http|cron[.]schedule)')) THEN
    RAISE EXCEPTION 'Unexpected live-project or outbound scheduler wiring';
  END IF;
  IF to_regclass('cron.job') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM cron.job WHERE active)' INTO scheduled_jobs;
    IF scheduled_jobs THEN RAISE EXCEPTION 'Unexpected active scheduled job'; END IF;
  END IF;
END;
$verify$;

SET LOCAL ROLE service_role;
DO $verify$
BEGIN
  IF public.billing_release_enabled() IS DISTINCT FROM false
    OR public.billing_resolve_purchaser('71000000-0000-4000-8000-000000000001') IS NOT NULL
    OR public.billing_check_active_session(NULL,NULL) IS DISTINCT FROM false
    OR public.billing_check_active_session('71000000-0000-4000-8000-000000000001','71000000-0000-4000-8000-000000000099') IS DISTINCT FROM false
    OR (public.billing_grace_config()->>'enabled')::boolean IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Read-only disabled/session bridge behavior failed';
  END IF;
END;
$verify$;
RESET ROLE;
ROLLBACK;
SELECT 'PASS: structural ACL/RLS inventory and read-only OFF behavior; no Auth or lifecycle qualification' AS result;
