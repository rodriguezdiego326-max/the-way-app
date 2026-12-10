-- Only the verified empty Stage A project or contained CI. Stop on any error.
-- Synthetic UUIDs satisfy foreign keys. No credentials, identities or sessions.
-- This does not invoke the Auth admin API. Identity sequence gaps are expected.
BEGIN;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '3s';
DO $guard$
BEGIN
  IF EXISTS (SELECT FROM auth.users) OR EXISTS (SELECT FROM auth.sessions)
    OR EXISTS (SELECT FROM public.profiles) OR EXISTS (SELECT FROM public.family_profiles)
    OR EXISTS (SELECT FROM private.app_admins) OR EXISTS (SELECT FROM public.church_profiles)
    OR EXISTS (SELECT FROM public.account_deletion_audit) OR EXISTS (SELECT FROM public.prayers)
    OR EXISTS (SELECT FROM billing_candidate.family_seats) OR EXISTS (SELECT FROM billing_candidate.adult_review_requests)
    OR (SELECT count(*) FROM billing_candidate.purchase_binding_config WHERE singleton AND NOT enabled) <> 1
    OR (SELECT count(*) FROM billing_candidate.feature_enforcement_config WHERE singleton AND NOT enabled) <> 1
    OR (SELECT count(*) FROM billing_candidate.grace_config WHERE singleton AND NOT enabled) <> 1
    OR EXISTS (SELECT FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
      WHERE NOT t.tgisinternal AND (c.relnamespace IN ('public'::regnamespace,'private'::regnamespace,'billing_candidate'::regnamespace)
        OR t.tgrelid='auth.users'::regclass))
    OR to_regclass('cron.job') IS NOT NULL
  THEN RAISE EXCEPTION 'staging isolation prerequisite failed'; END IF;
END $guard$;

-- 1 keeps household A after 2 leaves. 4 inherits B from 3. 5 owns C alone.
INSERT INTO auth.users(id) SELECT ('73000000-0000-4000-8000-00000000000'||i)::uuid FROM generate_series(1,5) i;
INSERT INTO public.profiles(id,display_name) SELECT id,'Synthetic' FROM auth.users;
INSERT INTO public.prayers(user_id,title) SELECT id,'Synthetic prayer' FROM auth.users;
INSERT INTO public.church_profiles(user_id,name) VALUES ('73000000-0000-4000-8000-000000000003','Synthetic church');
INSERT INTO public.church_live_translation_settings(church_id,created_by_profile_id,updated_by_profile_id)
  SELECT id,user_id,'73000000-0000-4000-8000-000000000004' FROM public.church_profiles;

SET LOCAL ROLE authenticated;
DO $households$
DECLARE i int; fid uuid; invitation text; actor text;
BEGIN
  FOR i IN 1..5 LOOP
    actor := '73000000-0000-4000-8000-00000000000'||i;
    PERFORM set_config('request.jwt.claim.sub',actor,true);
    PERFORM set_config('request.jwt.claims',json_build_object('sub',actor,'role','authenticated','aal','aal1')::text,true);
    IF i % 2 = 1 THEN
      SELECT id INTO STRICT fid FROM public.create_family_profile('Synthetic '||i);
      INSERT INTO public.family_walks(family_profile_id,topic,passage_reference) VALUES(fid,'Shared','John 1');
      IF i < 5 THEN
        SELECT invite_code INTO STRICT invitation FROM public.create_family_invitation(fid,24);
      END IF;
    ELSIF (public.accept_family_invitation(invitation)->>'status') IS DISTINCT FROM 'joined' THEN
      RAISE EXCEPTION 'join failed';
    END IF;
  END LOOP;
  BEGIN
    PERFORM public.delete_account_data(actor::uuid,'forbidden');
    RAISE EXCEPTION 'authenticated unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $households$;
SET LOCAL ROLE anon;
DO $deny$
BEGIN
  BEGIN
    PERFORM public.delete_account_data('73000000-0000-4000-8000-000000000001','forbidden');
    RAISE EXCEPTION 'anonymous unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $deny$;
RESET ROLE;

INSERT INTO billing_candidate.adult_review_requests(membership_id,account_id)
  SELECT id,profile_id FROM public.family_account_memberships;
INSERT INTO billing_candidate.family_seats(
  family_id,purchaser_id,recipient_id,purchaser_membership_id,recipient_membership_id,state,accepted_at)
  SELECT a.family_profile_id,a.profile_id,b.profile_id,a.id,b.id,'accepted',now()
  FROM public.family_account_memberships a JOIN public.family_account_memberships b USING(family_profile_id)
  WHERE a.role='OWNER' AND b.role='ADULT';
DO $before$
BEGIN
  IF (SELECT count(*) FROM billing_candidate.family_seats) <> 2
    OR (SELECT count(*) FROM billing_candidate.adult_review_requests) <> 5
    OR (SELECT count(*) FROM public.family_walks) <> 3
  THEN RAISE EXCEPTION 'incomplete fixtures'; END IF;
END $before$;

-- Prove an interrupted outer transaction restores the household and audit.
SAVEPOINT interrupted;
SET LOCAL ROLE service_role;
SELECT public.delete_account_data('73000000-0000-4000-8000-000000000003','rolled-back');
RESET ROLE;
DO $during$
BEGIN
  IF (SELECT count(*) FROM public.profiles) <> 4 OR (SELECT count(*) FROM public.account_deletion_audit) <> 1
  THEN RAISE EXCEPTION 'deletion was not reached'; END IF;
END $during$;
ROLLBACK TO SAVEPOINT interrupted;
DO $restored$
BEGIN
  IF (SELECT count(*) FROM public.profiles) <> 5 OR EXISTS (SELECT FROM public.account_deletion_audit)
    OR (SELECT count(*) FROM billing_candidate.family_seats) <> 2
    OR NOT EXISTS (SELECT FROM public.church_live_translation_settings WHERE created_by_profile_id IS NOT NULL)
  THEN RAISE EXCEPTION 'savepoint failed'; END IF;
END $restored$;

SET LOCAL ROLE service_role;
SELECT public.delete_account_data('73000000-0000-4000-8000-000000000002','adult');
SELECT public.delete_account_data('73000000-0000-4000-8000-000000000003','owner');
SELECT public.delete_account_data('73000000-0000-4000-8000-000000000005','sole');
RESET ROLE;
DO $after$
DECLARE survivors uuid[] := ARRAY['73000000-0000-4000-8000-000000000001','73000000-0000-4000-8000-000000000004']::uuid[];
BEGIN
  IF (SELECT array_agg(id ORDER BY id) FROM public.profiles) IS DISTINCT FROM survivors
    OR (SELECT array_agg(user_id ORDER BY user_id) FROM public.prayers) IS DISTINCT FROM survivors
    OR (SELECT array_agg(profile_id ORDER BY profile_id) FROM public.family_profiles) IS DISTINCT FROM survivors
    OR (SELECT array_agg(profile_id ORDER BY profile_id) FROM public.family_account_memberships WHERE role='OWNER') IS DISTINCT FROM survivors
    OR (SELECT array_agg(account_id ORDER BY account_id) FROM billing_candidate.adult_review_requests) IS DISTINCT FROM survivors
    OR (SELECT count(*) FROM public.family_walks) <> 2 OR EXISTS (SELECT FROM billing_candidate.family_seats)
    OR NOT EXISTS (SELECT FROM public.church_live_translation_settings s JOIN public.church_profiles c ON c.id=s.church_id
      WHERE c.source='released' AND c.user_id IS NULL AND s.created_by_profile_id IS NULL
        AND s.updated_by_profile_id=survivors[2] AND s.provider_status='not_connected' AND NOT s.enabled)
    OR (SELECT count(*) FROM public.account_deletion_audit WHERE event='account_deletion') <> 3
    OR (SELECT count(*) FROM auth.users) <> 5 OR EXISTS (SELECT FROM auth.sessions)
  THEN RAISE EXCEPTION 'deletion outcome or Auth boundary mismatch'; END IF;
END $after$;
ROLLBACK;
DO $cleanup$
BEGIN
  IF EXISTS (SELECT FROM auth.users) OR EXISTS (SELECT FROM auth.sessions)
    OR EXISTS (SELECT FROM public.profiles) OR EXISTS (SELECT FROM public.family_profiles)
    OR EXISTS (SELECT FROM public.account_deletion_audit) OR EXISTS (SELECT FROM public.church_profiles)
    OR EXISTS (SELECT FROM public.church_live_translation_settings) OR EXISTS (SELECT FROM public.prayers)
    OR EXISTS (SELECT FROM billing_candidate.family_seats) OR EXISTS (SELECT FROM billing_candidate.adult_review_requests)
  THEN RAISE EXCEPTION 'fixture cleanup mismatch'; END IF;
END $cleanup$;
SELECT 'database-only deletion rehearsal' AS scope,
  (SELECT count(*) FROM auth.users) AS auth_rows, (SELECT count(*) FROM public.profiles) AS profiles,
  (SELECT count(*) FROM public.account_deletion_audit) AS audits,
  (SELECT count(*) FROM public.church_live_translation_settings) AS translation_settings,
  (SELECT count(*) FROM public.family_profiles) AS households,
  (SELECT count(*) FROM billing_candidate.family_seats) AS seats;
