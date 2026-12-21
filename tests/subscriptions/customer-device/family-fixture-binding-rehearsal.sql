-- Staging V2 only. Run this entire script as one transaction and roll back.
-- No actual Auth login, real household, persistent edits, or production access.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
DO $rehearse$
DECLARE a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
 sa uuid:=gen_random_uuid(); sb uuid:=gen_random_uuid(); sc uuid:=gen_random_uuid();
 f uuid:=gen_random_uuid(); g uuid:=gen_random_uuid(); phase text; actor uuid; sid uuid;
 own_expected int; foreign_expected int; profile_expected int; n int; checks int:=0; q int; denied boolean; expected int;
BEGIN
 IF (SELECT count(*) FROM auth.users)<>4 OR (SELECT count(*) FROM public.profiles)<>4
 OR EXISTS(SELECT 1 FROM auth.users WHERE email LIKE 'solapath-owner-features-%@example.invalid')
 THEN RAISE EXCEPTION 'staging fixture baseline drift'; END IF;
 INSERT INTO auth.users(id,email,raw_app_meta_data) VALUES
 (a,'solapath-owner-features-rehearsal-'||a||'@example.invalid','{"solapath_fixture":"customer-device-qualification-v1"}'),
 (b,'solapath-owner-features-rehearsal-'||b||'@example.invalid','{"solapath_fixture":"customer-device-qualification-v1"}'),
 (c,'solapath-owner-features-rehearsal-'||c||'@example.invalid','{"solapath_fixture":"customer-device-qualification-v1"}');
 INSERT INTO public.profiles(id,display_name,app_language) VALUES(a,'Fixture owner','en'),(b,'Fixture adult','es'),(c,'Fixture outsider','en');
 INSERT INTO auth.sessions(id,user_id,not_after) VALUES(sa,a,clock_timestamp()+interval '1 hour'),(sb,b,clock_timestamp()+interval '1 hour'),(sc,c,clock_timestamp()+interval '1 hour');
 INSERT INTO public.family_profiles(id,profile_id,family_name) VALUES(f,a,'Synthetic household A'),(g,c,'Synthetic household B');
 INSERT INTO public.family_account_memberships(family_profile_id,profile_id,role) VALUES(f,a,'OWNER'),(f,b,'ADULT'),(g,c,'OWNER');
 FOREACH phase IN ARRAY ARRAY['owner','adult','outsider','active_lease','pending_auth','expired_session','survivor'] LOOP
  RESET ROLE;
  actor:=CASE WHEN phase IN ('adult','survivor') THEN b WHEN phase='outsider' THEN c ELSE a END;
  sid:=CASE WHEN actor=b THEN sb WHEN actor=c THEN sc ELSE sa END;
  IF phase='active_lease' THEN INSERT INTO account_closure.in_flight(account_id,attempt,expires_at) VALUES(a,gen_random_uuid(),'infinity');
  ELSIF phase='pending_auth' THEN DELETE FROM account_closure.in_flight WHERE account_id=a; INSERT INTO account_closure.pending_auth(account_id) VALUES(a);
  ELSIF phase='expired_session' THEN DELETE FROM account_closure.pending_auth WHERE account_id=a; UPDATE auth.sessions SET not_after=clock_timestamp()-interval '1 minute' WHERE id=sa;
  END IF;
  own_expected:=CASE WHEN phase IN ('owner','adult','survivor') THEN 1 ELSE 0 END;
  foreign_expected:=CASE WHEN phase='outsider' THEN 1 ELSE 0 END;
  profile_expected:=CASE WHEN phase IN ('active_lease','pending_auth','expired_session') THEN 0 ELSE 1 END;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',actor,'session_id',sid,'exp',extract(epoch from clock_timestamp()+interval '1 hour'))::text,true);
  SET LOCAL ROLE authenticated;
  FOR q IN 1..4 LOOP
   n:=NULL; denied:=false;
   expected:=CASE q WHEN 1 THEN own_expected WHEN 2 THEN foreign_expected WHEN 3 THEN own_expected*2 ELSE foreign_expected END;
   BEGIN
    CASE q
     WHEN 1 THEN SELECT count(id) INTO n FROM public.family_profiles WHERE id=f;
     WHEN 2 THEN SELECT count(id) INTO n FROM public.family_profiles WHERE id=g;
     WHEN 3 THEN SELECT count(profile_id) INTO n FROM public.family_account_memberships WHERE family_profile_id=f;
     WHEN 4 THEN SELECT count(profile_id) INTO n FROM public.family_account_memberships WHERE family_profile_id=g;
    END CASE;
   EXCEPTION WHEN insufficient_privilege THEN denied:=true;
   END;
   IF phase IN ('active_lease','pending_auth','expired_session') THEN
    IF NOT denied AND n IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'inactive fixture household access % %',phase,q; END IF;
   ELSE
    IF denied OR n IS DISTINCT FROM expected THEN RAISE EXCEPTION 'active fixture household mismatch % %',phase,q; END IF;
   END IF;
   checks:=checks+1;
  END LOOP;
  -- Do not assert archived profile is denied by a separate permissive own
  -- profile rule; only the household rows above are this rehearsal's gate.
  IF phase NOT IN ('active_lease','pending_auth','expired_session') THEN
    SELECT count(id) INTO n FROM public.profiles WHERE id=actor;
    IF n<>profile_expected THEN RAISE EXCEPTION 'fixture own profile mismatch %',phase; END IF; checks:=checks+1;
    SELECT count(id) INTO n FROM public.profiles WHERE id IN(a,b,c) AND id<>actor;
    IF n<>0 THEN RAISE EXCEPTION 'fixture peer profile mismatch %',phase; END IF; checks:=checks+1;
  END IF;
 END LOOP;
 RESET ROLE;
 IF checks<>36 THEN RAISE EXCEPTION 'incomplete rehearsal'; END IF;
 PERFORM set_config('solapath.qa_family_binding_count',checks::text,true);
END;
$rehearse$;
SELECT current_setting('solapath.qa_family_binding_count')::integer AS passed;
ROLLBACK;

