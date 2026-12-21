-- Staging-only transaction. No policy, grant, function or external changes.
-- Only disposable fixture IDs are read. Not signed login or invite delivery.
BEGIN;
DO $exercise$
DECLARE
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
 sa uuid:=gen_random_uuid(); sb uuid:=gen_random_uuid(); sc uuid:=gen_random_uuid();
 fa uuid:=gen_random_uuid(); fc uuid:=gen_random_uuid();
 ia uuid:=gen_random_uuid(); ic uuid:=gen_random_uuid();
 actor uuid; sess uuid; phase text; target uuid; expected int; found_rows int; denied bool; passed int:=0;
BEGIN
 IF public.billing_release_enabled() IS DISTINCT FROM false
 OR (SELECT count(*) FROM auth.users)<>4 OR (SELECT count(*) FROM public.profiles)<>4
 OR (SELECT encode(sha256(convert_to(string_agg(id::text,',' ORDER BY id::text),'UTF8')),'hex') FROM auth.users) IS DISTINCT FROM 'aadacf07d79d05f3015365bed4c8d09d6c86bde6fdea1beed5fb7b3ea4d0d258'
 OR (SELECT encode(sha256(convert_to(string_agg(id::text,',' ORDER BY id::text),'UTF8')),'hex') FROM public.profiles) IS DISTINCT FROM 'aadacf07d79d05f3015365bed4c8d09d6c86bde6fdea1beed5fb7b3ea4d0d258'
 OR NOT has_table_privilege('authenticated','public.family_invitations','SELECT')
 OR has_table_privilege('authenticated','public.family_invitations','INSERT,UPDATE,DELETE')
 OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='family_invitations' AND policyname='qualification_active_family_session_v1' AND permissive='RESTRICTIVE')
 THEN RAISE EXCEPTION 'baseline drift'; END IF;
 INSERT INTO auth.users(id,email,raw_app_meta_data) VALUES
 (a,'family-qa-'||a||'@example.invalid','{"solapath_fixture":"family-invitation-rollback-20261221"}'),
 (b,'family-qa-'||b||'@example.invalid','{"solapath_fixture":"family-invitation-rollback-20261221"}'),
 (c,'family-qa-'||c||'@example.invalid','{"solapath_fixture":"family-invitation-rollback-20261221"}');
 INSERT INTO public.profiles(id,display_name) VALUES(a,'Synthetic family owner A'),(b,'Synthetic family adult B'),(c,'Synthetic family owner C');
 INSERT INTO auth.sessions(id,user_id,not_after) VALUES(sa,a,clock_timestamp()+interval '1 hour'),(sb,b,clock_timestamp()+interval '1 hour'),(sc,c,clock_timestamp()+interval '1 hour');
 INSERT INTO public.family_profiles(id,profile_id,family_name) VALUES(fa,a,'Synthetic family A'),(fc,c,'Synthetic family C');
 INSERT INTO public.family_account_memberships(family_profile_id,profile_id,role) VALUES(fa,a,'OWNER'),(fa,b,'ADULT'),(fc,c,'OWNER');
 INSERT INTO public.family_invitations(id,family_profile_id,created_by_profile_id,invite_code,expires_at)
 VALUES (ia,fa,a,replace(gen_random_uuid()::text,'-',''),clock_timestamp()+interval '1 hour'),
 (ic,fc,c,replace(gen_random_uuid()::text,'-',''),clock_timestamp()+interval '1 hour');
 FOR phase IN SELECT unnest(ARRAY['owner_a_own','owner_a_foreign','adult_b_own','adult_b_foreign','owner_c_own','owner_c_foreign','wrong_session','missing_session','expired_session','auth_insert','auth_update','auth_delete','anon_read']) LOOP
 RESET ROLE;
 actor:=CASE WHEN phase LIKE 'adult_b%' THEN b WHEN phase LIKE 'owner_c%' THEN c ELSE a END;
 sess:=CASE WHEN phase='wrong_session' THEN sb WHEN actor=b THEN sb WHEN actor=c THEN sc ELSE sa END;
 target:=CASE WHEN phase IN ('owner_a_foreign','adult_b_foreign','owner_c_own') THEN ic ELSE ia END;
 expected:=CASE WHEN phase IN ('owner_a_own','owner_c_own') THEN 1 ELSE 0 END;
 IF phase='expired_session' THEN UPDATE auth.sessions SET not_after=clock_timestamp()-interval '1 minute' WHERE id=sa;
 ELSIF phase='auth_insert' THEN UPDATE auth.sessions SET not_after=clock_timestamp()+interval '1 hour' WHERE id=sa; END IF;
 PERFORM set_config('request.jwt.claim.sub',actor::text,true);
 PERFORM set_config('request.jwt.claims',CASE WHEN phase='missing_session' THEN jsonb_build_object('role','authenticated','sub',actor)::text ELSE jsonb_build_object('role','authenticated','sub',actor,'session_id',sess,'exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text END,true);
 IF phase='anon_read' THEN
  PERFORM set_config('request.jwt.claim.sub','',true);
  PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
  SET LOCAL ROLE anon;
 ELSE SET LOCAL ROLE authenticated; END IF;
 denied:=false; found_rows:=0;
 BEGIN
  CASE phase
   WHEN 'auth_insert' THEN INSERT INTO public.family_invitations(family_profile_id,created_by_profile_id,invite_code) VALUES(fa,a,replace(gen_random_uuid()::text,'-',''));
   WHEN 'auth_update' THEN UPDATE public.family_invitations SET expires_at=clock_timestamp() WHERE id=ia;
   WHEN 'auth_delete' THEN DELETE FROM public.family_invitations WHERE id=ia;
   ELSE SELECT count(*) INTO found_rows FROM public.family_invitations WHERE id=target;
  END CASE;
 EXCEPTION WHEN insufficient_privilege THEN denied:=true; found_rows:=0; END;
 IF phase IN ('auth_insert','auth_update','auth_delete','anon_read') THEN
  IF NOT denied THEN RAISE EXCEPTION 'unexpected grant %',phase; END IF;
 ELSIF found_rows<>expected OR (expected=1 AND denied) THEN RAISE EXCEPTION 'unexpected read %: %',phase,found_rows; END IF;
 passed:=passed+1;
 END LOOP;
 RESET ROLE;
 IF passed<>13 THEN RAISE EXCEPTION 'incomplete'; END IF;
 PERFORM set_config('solapath.family_invitation_qa_passed',passed::text,true);
END $exercise$;
SELECT current_setting('solapath.family_invitation_qa_passed')::int AS passed;
ROLLBACK;
