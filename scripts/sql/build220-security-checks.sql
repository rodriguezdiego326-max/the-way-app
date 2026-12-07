-- Run only against disposable local Supabase after applying the candidate patch.
BEGIN;
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace
    WHERE s.nspname='private' AND c.relname IN ('app_admins','church_admin_audit_log','church_group_invites','church_live_provider_config','church_study_delete_audit')
    AND c.relrowsecurity AND NOT c.relforcerowsecurity;
  IF n <> 5 THEN RAISE EXCEPTION 'Expected five RLS-enabled private tables'; END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace
    WHERE s.nspname='private' AND c.relname IN ('app_admins','church_admin_audit_log','church_group_invites','church_live_provider_config','church_study_delete_audit')
    AND (has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE')))
    THEN RAISE EXCEPTION 'Unexpected client grants'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid='public.delete_my_sermon(uuid)'::regprocedure AND proconfig @> ARRAY['search_path=""'])
    THEN RAISE EXCEPTION 'Sermon search path not hardened'; END IF;
  IF has_function_privilege('anon','public.delete_my_sermon(uuid)','EXECUTE') THEN RAISE EXCEPTION 'Anonymous sermon deletion grant'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role' AND rolbypassrls)
    OR NOT has_table_privilege('service_role','private.church_live_provider_config','SELECT')
    THEN RAISE EXCEPTION 'Live provider service access changed'; END IF;
END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}',true);
DO $$
BEGIN
  BEGIN
    PERFORM public.owner_portal_access();
    RAISE EXCEPTION 'Unauthorized owner access unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF EXISTS (SELECT 1 FROM public.get_family_account_summaries('00000000-0000-4000-8000-000000000002')) THEN
    RAISE EXCEPTION 'Nonmember family access';
  END IF;
END $$;
ROLLBACK;
