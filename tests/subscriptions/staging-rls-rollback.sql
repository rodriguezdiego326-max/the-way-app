-- DB-ONLY synthetic policy test. Run only on the fresh reviewed staging target
-- (project_id=ovtkhdsvbkvqjbkujrqw) or the contained disposable CI database.
-- The caller, not current_database(), must bind the exact project identity.
-- Stop on the first SQL error (psql -X -v ON_ERROR_STOP=1, or an API that
-- rejects the entire batch). Never accept a final PASS after any SQL error;
-- a client that continues after ROLLBACK could otherwise mask a failed check.
-- Require prerequisite.sql + candidate14, default controls OFF, empty Auth and
-- profile tables, and no user-defined triggers. All changes roll back.
-- The four auth.users rows below ONLY satisfy real foreign keys. They have no
-- email/password/identities/sessions. SET ROLE/claims are deliberate database
-- impersonation, NOT real Auth, signed JWT, session, MFA, Apple, or age proof.
-- No paid entitlement, full-app deletion/export, or Library scenario is tested.
BEGIN;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '3s';
SET LOCAL row_security = on;

DO $verify$
BEGIN
  IF EXISTS (SELECT 1 FROM auth.users) OR EXISTS (SELECT 1 FROM auth.sessions)
    OR EXISTS (SELECT 1 FROM public.profiles) OR EXISTS (SELECT 1 FROM public.family_profiles)
    OR EXISTS (SELECT 1 FROM private.app_admins) THEN
    RAISE EXCEPTION 'Synthetic rollback checks require an empty isolated Auth/profile foundation';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE NOT t.tgisinternal AND (n.nspname IN ('public','private','billing_candidate')
      OR t.tgrelid='auth.users'::regclass)) THEN
    RAISE EXCEPTION 'Synthetic fixture creation is blocked by unexpected application/Auth triggers';
  END IF;
  IF (SELECT count(*) FROM billing_candidate.purchase_binding_config WHERE singleton AND NOT enabled) <> 1
    OR (SELECT count(*) FROM billing_candidate.feature_enforcement_config WHERE singleton AND NOT enabled) <> 1
    OR (SELECT count(*) FROM billing_candidate.grace_config WHERE singleton AND NOT enabled) <> 1 THEN
    RAISE EXCEPTION 'Synthetic rollback checks require all three controls OFF';
  END IF;
END;
$verify$;

INSERT INTO auth.users(id) VALUES
 ('71000000-0000-4000-8000-000000000001'), -- household A owner
 ('71000000-0000-4000-8000-000000000002'), -- household A adult
 ('71000000-0000-4000-8000-000000000003'), -- household B owner
 ('71000000-0000-4000-8000-000000000004'); -- APP_OWNER, no household
INSERT INTO public.profiles(id,display_name)
 SELECT id,'Synthetic rollback fixture' FROM auth.users;
INSERT INTO private.app_admins(profile_id,role)
 VALUES ('71000000-0000-4000-8000-000000000004','APP_OWNER');

SET LOCAL ROLE authenticated;
DO $verify$
DECLARE f public.family_profiles; invitation public.family_invitations; n integer;
BEGIN
  PERFORM set_config('request.jwt.claim.sub','71000000-0000-4000-8000-000000000001',true);
  PERFORM set_config('request.jwt.claims','{"sub":"71000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}',true);
  SELECT * INTO f FROM public.create_family_profile('Synthetic household A');
  PERFORM set_config('solapath.test.family_a',f.id::text,true);
  SELECT * INTO invitation FROM public.create_family_invitation(f.id,24);
  PERFORM set_config('solapath.test.invite_a',invitation.invite_code,true);
  IF (SELECT count(*) FROM public.profiles) <> 1 OR NOT private.is_family_owner(f.id) THEN
    RAISE EXCEPTION 'Own-profile isolation or actual family-owner RPC failed';
  END IF;
  UPDATE public.profiles SET display_name='Synthetic self update' WHERE id=auth.uid();
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>1 THEN RAISE EXCEPTION 'Own-profile update failed'; END IF;
  UPDATE public.profiles SET display_name='must not change' WHERE id='71000000-0000-4000-8000-000000000003';
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>0 THEN RAISE EXCEPTION 'Cross-account profile update was allowed'; END IF;
  UPDATE public.family_profiles SET family_name='Synthetic household A updated' WHERE id=f.id;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>1 THEN RAISE EXCEPTION 'Household owner update failed'; END IF;
  BEGIN
    UPDATE public.family_profiles SET profile_id='71000000-0000-4000-8000-000000000003' WHERE id=f.id;
    RAISE EXCEPTION 'Family owner reassignment must be denied';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  INSERT INTO public.family_members(id,family_profile_id,nickname) VALUES('71000000-0000-4000-8000-000000000101',f.id,'Synthetic child');
  INSERT INTO public.family_walks(id,family_profile_id,topic,passage_reference) VALUES('71000000-0000-4000-8000-000000000101',f.id,'Synthetic walk','John 1');

  PERFORM set_config('request.jwt.claim.sub','71000000-0000-4000-8000-000000000003',true);
  PERFORM set_config('request.jwt.claims','{"sub":"71000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}',true);
  SELECT * INTO f FROM public.create_family_profile('Synthetic household B');
  PERFORM set_config('solapath.test.family_b',f.id::text,true);
  INSERT INTO public.family_members(id,family_profile_id,nickname) VALUES('71000000-0000-4000-8000-000000000102',f.id,'Synthetic child');
  INSERT INTO public.family_walks(id,family_profile_id,topic,passage_reference) VALUES('71000000-0000-4000-8000-000000000102',f.id,'Synthetic walk','John 1');
END;
$verify$;

DO $verify$
DECLARE a uuid:=current_setting('solapath.test.family_a')::uuid;
  b uuid:=current_setting('solapath.test.family_b')::uuid; t text; n integer; result jsonb; membership uuid;
BEGIN
  PERFORM set_config('request.jwt.claim.sub','71000000-0000-4000-8000-000000000002',true);
  PERFORM set_config('request.jwt.claims','{"sub":"71000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2","user_metadata":{"role":"APP_OWNER","plan":"family","is_app_owner":true,"billing_enabled":true}}',true);
  IF public.get_app_admin_role() IS NOT NULL OR private.billing_can_create_family_content(b) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'User-editable metadata must not grant owner authority or household access';
  END IF;
  result:=public.accept_family_invitation(current_setting('solapath.test.invite_a'));
  IF result->>'status' IS DISTINCT FROM 'joined' OR (result->>'family_profile_id')::uuid IS DISTINCT FROM a
    OR (SELECT count(*) FROM public.family_account_memberships)<>2
    OR (SELECT count(*) FROM public.family_profiles)<>1
    OR EXISTS(SELECT 1 FROM public.family_invitations) THEN
    RAISE EXCEPTION 'Actual invitation join, household visibility, or owner-only invitation read failed';
  END IF;
  SELECT id INTO membership FROM public.family_account_memberships WHERE profile_id=auth.uid();
  PERFORM set_config('solapath.test.membership_a',membership::text,true);
  UPDATE public.family_profiles SET family_name='must not change' WHERE id=a;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n<>0 THEN RAISE EXCEPTION 'ADULT changed owner-only family fields'; END IF;
  BEGIN
    UPDATE public.family_account_memberships SET role='OWNER' WHERE profile_id=auth.uid();
    RAISE EXCEPTION 'Direct membership role escalation must be denied';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.family_invitations(family_profile_id,invite_code) VALUES(a,repeat('0',32));
    RAISE EXCEPTION 'Direct invitation mutation must be denied';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.request_family_adult_review(membership);
    RAISE EXCEPTION 'Adult review without an active session must be denied';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM<>'active_session_required' THEN RAISE EXCEPTION 'Unexpected adult-review rejection layer'; END IF;
  END;

  INSERT INTO public.family_members(id,family_profile_id,nickname) VALUES('71000000-0000-4000-8000-000000000103',a,'Synthetic co-member child');
  INSERT INTO public.family_walks(id,family_profile_id,topic,passage_reference) VALUES('71000000-0000-4000-8000-000000000103',a,'Synthetic co-member walk','John 1');
  FOREACH t IN ARRAY ARRAY['family_members','family_walks'] LOOP
    EXECUTE format('SELECT count(*) FROM public.%I',t) INTO n;
    IF n<>2 THEN RAISE EXCEPTION 'Household row visibility failed: %',t; END IF;
    EXECUTE format('UPDATE public.%I SET family_profile_id=$1 WHERE id=$2',t) USING a,'71000000-0000-4000-8000-000000000101'::uuid;
    GET DIAGNOSTICS n=ROW_COUNT;
    IF n<>1 THEN RAISE EXCEPTION 'Same-household update failed: %',t; END IF;
    BEGIN
      EXECUTE format('UPDATE public.%I SET family_profile_id=$1 WHERE id=$2',t) USING b,'71000000-0000-4000-8000-000000000101'::uuid;
      RAISE EXCEPTION 'Cross-household reassignment must be denied: %',t;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    EXECUTE format('UPDATE public.%I SET family_profile_id=$1 WHERE id=$2',t) USING a,'71000000-0000-4000-8000-000000000102'::uuid;
    GET DIAGNOSTICS n=ROW_COUNT;
    IF n<>0 THEN RAISE EXCEPTION 'Cross-household update was allowed: %',t; END IF;
    EXECUTE format('DELETE FROM public.%I WHERE id=$1',t) USING '71000000-0000-4000-8000-000000000102'::uuid;
    GET DIAGNOSTICS n=ROW_COUNT;
    IF n<>0 THEN RAISE EXCEPTION 'Cross-household delete was allowed: %',t; END IF;
    EXECUTE format('DELETE FROM public.%I WHERE id=$1',t) USING '71000000-0000-4000-8000-000000000103'::uuid;
    GET DIAGNOSTICS n=ROW_COUNT;
    IF n<>1 THEN RAISE EXCEPTION 'Same-household delete failed: %',t; END IF;
  END LOOP;
  BEGIN
    INSERT INTO public.family_members(family_profile_id,nickname) VALUES(b,'must not insert');
    RAISE EXCEPTION 'Cross-household child INSERT must be denied';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.family_walks(family_profile_id,topic,passage_reference) VALUES(b,'must not insert','John 1');
    RAISE EXCEPTION 'Cross-household walk INSERT must be denied';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$verify$;

RESET ROLE;
DO $verify$
BEGIN
  -- The trusted test connection can call this otherwise ungranted helper.
  -- It still receives the ordinary user's synthetic metadata/aal2 claims;
  -- the actual private owner registry, not those claims, decides authority.
  BEGIN
    PERFORM private.require_app_owner();
    RAISE EXCEPTION 'User metadata must not satisfy the real owner guard';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM<>'app_owner_required' THEN RAISE EXCEPTION 'Unexpected owner-authority rejection layer'; END IF;
  END;
END;
$verify$;
SET LOCAL ROLE authenticated;

DO $verify$
DECLARE a uuid:=current_setting('solapath.test.family_a')::uuid;
BEGIN
  PERFORM set_config('request.jwt.claim.sub','71000000-0000-4000-8000-000000000004',true);
  PERFORM set_config('request.jwt.claims','{"sub":"71000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal2"}',true);
  IF public.get_app_admin_role() IS DISTINCT FROM 'APP_OWNER'
    OR private.billing_can_create_family_content(a) IS DISTINCT FROM false
    OR EXISTS(SELECT 1 FROM public.family_members) OR EXISTS(SELECT 1 FROM public.family_walks)
    OR EXISTS(SELECT 1 FROM public.family_profiles) OR EXISTS(SELECT 1 FROM public.family_account_memberships) THEN
    RAISE EXCEPTION 'APP_OWNER must not bypass household membership';
  END IF;
  BEGIN
    INSERT INTO public.family_members(family_profile_id,nickname) VALUES(a,'must not insert');
    RAISE EXCEPTION 'Outside APP_OWNER child INSERT must be denied';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.family_walks(family_profile_id,topic,passage_reference) VALUES(a,'must not insert','John 1');
    RAISE EXCEPTION 'Outside APP_OWNER walk INSERT must be denied';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub','71000000-0000-4000-8000-000000000002',true);
  PERFORM set_config('request.jwt.claims','{"sub":"71000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1"}',true);
  PERFORM public.leave_family(a);
  IF EXISTS(SELECT 1 FROM public.family_members) OR EXISTS(SELECT 1 FROM public.family_walks)
    OR EXISTS(SELECT 1 FROM public.family_profiles) OR EXISTS(SELECT 1 FROM public.family_account_memberships)
    OR private.billing_can_create_family_content(a) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Leaving the real household must immediately remove database access';
  END IF;
  BEGIN
    INSERT INTO public.family_members(family_profile_id,nickname) VALUES(a,'must not insert');
    RAISE EXCEPTION 'Former-member INSERT must be denied';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.billing_release_enabled();
    RAISE EXCEPTION 'Authenticated direct service bridge must be denied';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$verify$;

RESET ROLE;
SET LOCAL ROLE service_role;
DO $verify$
BEGIN
  IF public.billing_release_enabled() IS DISTINCT FROM false
    OR public.billing_reserve_ask('71000000-0000-4000-8000-000000000001',false,false,false) IS DISTINCT FROM 'disabled'
    OR public.billing_enqueue_refresh() IS DISTINCT FROM 0
    OR EXISTS(SELECT 1 FROM public.billing_claim_notification())
    OR EXISTS(SELECT 1 FROM public.billing_claim_refresh())
    OR public.billing_invite_family_seat('71000000-0000-4000-8000-000000000001',current_setting('solapath.test.family_a')::uuid,'71000000-0000-4000-8000-000000000002') IS NOT NULL THEN
    RAISE EXCEPTION 'Default-OFF service behavior failed';
  END IF;
END;
$verify$;
RESET ROLE;
DO $verify$
BEGIN
  IF (SELECT count(*) FROM public.family_members)<>2 OR (SELECT count(*) FROM public.family_walks)<>2
    OR (SELECT count(*) FROM public.family_account_memberships)<>2
    OR EXISTS(SELECT 1 FROM billing_candidate.daily_usage)
    OR EXISTS(SELECT 1 FROM billing_candidate.family_seats)
    OR EXISTS(SELECT 1 FROM billing_candidate.adult_review_requests)
    OR EXISTS(SELECT 1 FROM auth.sessions)
    OR EXISTS(SELECT 1 FROM billing_candidate.purchase_binding_config WHERE enabled)
    OR EXISTS(SELECT 1 FROM billing_candidate.feature_enforcement_config WHERE enabled)
    OR EXISTS(SELECT 1 FROM billing_candidate.grace_config WHERE enabled) THEN
    RAISE EXCEPTION 'Unexpected synthetic fixture or gated-operation side effect';
  END IF;
END;
$verify$;
ROLLBACK;

DO $verify$
BEGIN
  IF EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM auth.sessions)
    OR EXISTS(SELECT 1 FROM public.profiles) OR EXISTS(SELECT 1 FROM public.family_profiles)
    OR EXISTS(SELECT 1 FROM private.app_admins) THEN
    RAISE EXCEPTION 'Synthetic rollback did not restore the empty foundation';
  END IF;
END;
$verify$;
SELECT 'PASS: synthetic database household/RLS/OFF checks; all fixtures rolled back; no real Auth/MFA qualification' AS result;
