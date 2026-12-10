-- Local contained DB fixture only; no real Auth sign-in, session, MFA, or church
-- lifecycle claim. Two auth.users rows satisfy actual foreign keys only: no
-- password/email/identity/session. Claims below are deliberate SQL impersonation.
-- Caller must stop on first error. Every fixture mutation is rolled back.
BEGIN;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '3s';
DO $verify$
BEGIN
  IF EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM auth.sessions)
    OR EXISTS(SELECT 1 FROM public.profiles) OR EXISTS(SELECT 1 FROM public.sermons)
    OR EXISTS(SELECT 1 FROM public.sermon_notes) OR EXISTS(SELECT 1 FROM private.app_admins)
    OR EXISTS(SELECT 1 FROM public.family_profiles) THEN
    RAISE EXCEPTION 'legacy_runtime_requires_empty_fixture';
  END IF;
  IF NOT has_function_privilege('authenticated','public.owner_portal_access()','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.delete_my_sermon(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'runtime_execute_grant_missing';
  END IF;
  IF EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace WHERE NOT t.tgisinternal
    AND (n.nspname IN ('public','private') OR t.tgrelid='auth.users'::regclass)) THEN
    RAISE EXCEPTION 'runtime_unexpected_user_trigger';
  END IF;
END;
$verify$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','75000000-0000-4000-8000-000000000001',true);
SELECT set_config('request.jwt.claims','{"sub":"75000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}',true);
DO $verify$
BEGIN
  BEGIN
    PERFORM public.owner_portal_access();
    RAISE EXCEPTION 'owner_gate_unexpected_success';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM<>'owner_required' THEN RAISE EXCEPTION 'owner_gate_not_reached'; END IF;
  END;
END;
$verify$;
SELECT set_config('request.jwt.claim.sub','',true);
SELECT set_config('request.jwt.claims','{}',true);
DO $verify$
BEGIN
  BEGIN
    PERFORM public.delete_my_sermon('75000000-0000-4000-8000-000000000101');
    RAISE EXCEPTION 'missing_identity_delete_unexpected_success';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM<>'not_authenticated' THEN RAISE EXCEPTION 'sermon_identity_guard_not_reached'; END IF;
  END;
END;
$verify$;
RESET ROLE;
INSERT INTO auth.users(id) VALUES
 ('75000000-0000-4000-8000-000000000001'),
 ('75000000-0000-4000-8000-000000000002');
INSERT INTO public.profiles(id,display_name) SELECT id,'Synthetic legacy security fixture' FROM auth.users;
-- NULL church_id intentionally excludes church-sharing and church CRUD semantics.
INSERT INTO public.sermons(id,church_id,date,passage,user_id) VALUES
 ('75000000-0000-4000-8000-000000000101',NULL,'2026-12-09T00:00:00Z','John 1','75000000-0000-4000-8000-000000000001'),
 ('75000000-0000-4000-8000-000000000102',NULL,'2026-12-09T00:00:00Z','John 1','75000000-0000-4000-8000-000000000002');
INSERT INTO public.sermon_notes(id,profile_id,sermon_id,notes) VALUES
 ('75000000-0000-4000-8000-000000000201','75000000-0000-4000-8000-000000000001','75000000-0000-4000-8000-000000000101','Synthetic owner note'),
 ('75000000-0000-4000-8000-000000000202','75000000-0000-4000-8000-000000000002','75000000-0000-4000-8000-000000000101','Synthetic other note'),
 ('75000000-0000-4000-8000-000000000203','75000000-0000-4000-8000-000000000002','75000000-0000-4000-8000-000000000102','Synthetic separate note');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','75000000-0000-4000-8000-000000000001',true);
SELECT set_config('request.jwt.claims','{"sub":"75000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}',true);
DO $verify$
BEGIN
  IF public.delete_my_sermon('75000000-0000-4000-8000-000000000101') IS DISTINCT FROM jsonb_build_object('deleted_notes',1,'sermon_deleted',false) THEN
    RAISE EXCEPTION 'owner_delete_must_preserve_other_user_notes';
  END IF;
  IF public.delete_my_sermon('75000000-0000-4000-8000-000000000102') IS DISTINCT FROM jsonb_build_object('deleted_notes',0,'sermon_deleted',false) THEN
    RAISE EXCEPTION 'cross_owner_sermon_delete_allowed';
  END IF;
END;
$verify$;
RESET ROLE;
DO $verify$
BEGIN
  IF (SELECT count(*) FROM public.sermons)<>2 OR (SELECT count(*) FROM public.sermon_notes)<>2
    OR EXISTS(SELECT 1 FROM public.sermon_notes WHERE profile_id='75000000-0000-4000-8000-000000000001')
    OR NOT EXISTS(SELECT 1 FROM public.sermon_notes WHERE id='75000000-0000-4000-8000-000000000202' AND notes='Synthetic other note')
    OR NOT EXISTS(SELECT 1 FROM public.sermon_notes WHERE id='75000000-0000-4000-8000-000000000203' AND notes='Synthetic separate note') THEN
    RAISE EXCEPTION 'cross_user_notes_or_parent_changed';
  END IF;
END;
$verify$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','75000000-0000-4000-8000-000000000002',true);
SELECT set_config('request.jwt.claims','{"sub":"75000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1"}',true);
DO $verify$
BEGIN
  IF public.delete_my_sermon('75000000-0000-4000-8000-000000000101') IS DISTINCT FROM jsonb_build_object('deleted_notes',1,'sermon_deleted',false) THEN
    RAISE EXCEPTION 'nonowner_must_not_delete_empty_parent';
  END IF;
  IF public.delete_my_sermon('75000000-0000-4000-8000-000000000102') IS DISTINCT FROM jsonb_build_object('deleted_notes',1,'sermon_deleted',true) THEN
    RAISE EXCEPTION 'owner_empty_parent_delete_failed';
  END IF;
END;
$verify$;
SELECT set_config('request.jwt.claim.sub','75000000-0000-4000-8000-000000000001',true);
SELECT set_config('request.jwt.claims','{"sub":"75000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}',true);
DO $verify$
BEGIN
  IF public.delete_my_sermon('75000000-0000-4000-8000-000000000101') IS DISTINCT FROM jsonb_build_object('deleted_notes',0,'sermon_deleted',true)
    OR public.delete_my_sermon('75000000-0000-4000-8000-000000000101') IS DISTINCT FROM jsonb_build_object('deleted_notes',0,'sermon_deleted',true) THEN
    RAISE EXCEPTION 'owner_retry_semantics_failed';
  END IF;
END;
$verify$;
RESET ROLE;
DO $verify$
BEGIN
  IF EXISTS(SELECT 1 FROM public.sermons) OR EXISTS(SELECT 1 FROM public.sermon_notes) THEN
    RAISE EXCEPTION 'runtime_fixture_delete_incomplete';
  END IF;
END;
$verify$;
ROLLBACK;
DO $verify$
BEGIN
  IF EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM auth.sessions)
    OR EXISTS(SELECT 1 FROM public.profiles) OR EXISTS(SELECT 1 FROM public.sermons)
    OR EXISTS(SELECT 1 FROM public.sermon_notes) OR EXISTS(SELECT 1 FROM private.app_admins) THEN
    RAISE EXCEPTION 'legacy_runtime_fixture_rollback_failed';
  END IF;
END;
$verify$;
SELECT 'PASS: real owner gate and sermon function; DB-only synthetic claims; all fixtures rolled back' AS result;
