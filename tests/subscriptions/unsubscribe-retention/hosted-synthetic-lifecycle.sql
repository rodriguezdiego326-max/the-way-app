-- STAGING axlfbhiedcrefyffmfvs ONLY. Existing named synthetic A; all row changes rollback.
BEGIN;
SET LOCAL statement_timeout='30s';SET LOCAL lock_timeout='5s';SET LOCAL idle_in_transaction_session_timeout='30s';
DO $verify$
DECLARE actor uuid; draft uuid:=gen_random_uuid(); attempt uuid:=gen_random_uuid(); generation uuid:=gen_random_uuid(); token text:=encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex'); before_state jsonb; after_state jsonb; baseline_audit bigint; passed boolean:=false;
BEGIN
 SELECT id INTO STRICT actor FROM auth.users WHERE email='solapath-qualification-v2-a17-a@example.invalid' AND email_confirmed_at IS NOT NULL AND deleted_at IS NULL AND NOT coalesce(is_anonymous,false) AND (banned_until IS NULL OR banned_until<=now()) FOR UPDATE;
 IF EXISTS(SELECT 1 FROM auth.sessions WHERE user_id=actor) THEN RAISE EXCEPTION 'synthetic_actor_has_active_session';END IF;
 SELECT jsonb_build_object('preferences',(SELECT jsonb_agg(to_jsonb(p) ORDER BY profile_id,channel) FROM private.communication_preferences p WHERE profile_id IN (SELECT id FROM auth.users WHERE email IN ('solapath-qualification-v2-a17-a@example.invalid','solapath-qualification-v2-a17-b@example.invalid','solapath-qualification-v2-a17-c@example.invalid'))),'enrollments',(SELECT jsonb_agg(to_jsonb(e) ORDER BY profile_id) FROM private.communication_email_enrollments e WHERE profile_id IN (SELECT id FROM auth.users WHERE email IN ('solapath-qualification-v2-a17-a@example.invalid','solapath-qualification-v2-a17-b@example.invalid','solapath-qualification-v2-a17-c@example.invalid'))),'profile',(SELECT to_jsonb(p) FROM public.profiles p WHERE id=actor)) INTO before_state;
 SELECT count(*) INTO baseline_audit FROM private.communication_audit_events;
 BEGIN
  UPDATE public.profiles SET onboarding_completed=true,app_language='en' WHERE id=actor;
  INSERT INTO private.communication_preferences(profile_id,channel,opted_in,updated_at) VALUES(actor,'email',true,clock_timestamp()) ON CONFLICT(profile_id,channel) DO UPDATE SET opted_in=true,updated_at=excluded.updated_at;
  INSERT INTO private.communication_email_enrollments(profile_id,generation,address_hash,enrolled_at,revoked_at) VALUES(actor,generation,private.communication_email_address_hash('solapath-qualification-v2-a17-a@example.invalid'),clock_timestamp(),NULL) ON CONFLICT(profile_id) DO UPDATE SET generation=excluded.generation,address_hash=excluded.address_hash,enrolled_at=excluded.enrolled_at,revoked_at=NULL;
  IF NOT private.communication_email_eligible(actor) THEN RAISE EXCEPTION 'synthetic_eligibility_failed';END IF;
  INSERT INTO private.communication_drafts(id,created_by,channel,audience,title_en,body_en,title_es,body_es) VALUES(draft,actor,'email','all','Synthetic retention test','No delivery','Prueba sintética','Sin envío');
  INSERT INTO private.communication_branded_owner_attempts(id,owner_id,session_id,draft_id,draft_revision,language,generation,address_hash,footer_hash) VALUES(attempt,actor,gen_random_uuid(),draft,1,'en',generation,repeat('a',64),repeat('b',64));
  BEGIN
   INSERT INTO private.communication_branded_owner_attempts(id,owner_id,session_id,draft_id,draft_revision,language,generation,address_hash,footer_hash) VALUES(gen_random_uuid(),actor,gen_random_uuid(),draft,1,'es',generation,repeat('a',64),repeat('b',64));
   RAISE EXCEPTION 'duplicate_reservation_not_blocked';
  EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'unresolved_owner_test' THEN RAISE;END IF;END;
  IF (SELECT count(*) FROM private.communication_audit_events)<>baseline_audit+1 THEN RAISE EXCEPTION 'audit_rollback_failed';END IF;
  UPDATE private.communication_branded_owner_attempts SET status='attempting',token_hash=private.communication_email_address_hash(token),token_expires_at=clock_timestamp()+interval '1 hour' WHERE id=attempt;
  UPDATE private.communication_branded_owner_attempts SET status='accepted' WHERE id=attempt;
  IF EXISTS(SELECT 1 FROM private.communication_owner_test_guard WHERE source_id=attempt) THEN RAISE EXCEPTION 'guard_not_released';END IF;
  PERFORM public.communication_email_test_unsubscribe('invalid');
  UPDATE private.communication_email_enrollments SET address_hash=repeat('0',64) WHERE profile_id=actor;
  PERFORM public.communication_email_test_unsubscribe(token);
  IF NOT (SELECT opted_in FROM private.communication_preferences WHERE profile_id=actor AND channel='email') THEN RAISE EXCEPTION 'mismatched_address_revoked';END IF;
  UPDATE private.communication_email_enrollments SET address_hash=private.communication_email_address_hash('solapath-qualification-v2-a17-a@example.invalid') WHERE profile_id=actor;
  PERFORM public.communication_email_test_unsubscribe(token);
  IF (SELECT opted_in FROM private.communication_preferences WHERE profile_id=actor AND channel='email') OR NOT EXISTS(SELECT 1 FROM private.communication_email_enrollments WHERE profile_id=actor AND revoked_at IS NOT NULL) OR NOT EXISTS(SELECT 1 FROM private.communication_branded_owner_attempts WHERE id=attempt AND unsubscribed_at IS NOT NULL) THEN RAISE EXCEPTION 'consent_revocation_failed';END IF;
  PERFORM public.communication_email_test_unsubscribe(token);
  IF (SELECT count(*) FROM private.communication_audit_events)<>baseline_audit+3 THEN RAISE EXCEPTION 'unexpected_unsubscribe_audit';END IF;
  BEGIN PERFORM unsubscribe_retention_candidate.apply_plan('[]'::jsonb);RAISE EXCEPTION 'cleanup_not_blocked';EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'retention_activation_blocked' THEN RAISE;END IF;END;
  RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='verified_synthetic_rollback';
 EXCEPTION WHEN no_data_found THEN IF SQLERRM<>'verified_synthetic_rollback' THEN RAISE;END IF;passed:=true;END;
 SELECT jsonb_build_object('preferences',(SELECT jsonb_agg(to_jsonb(p) ORDER BY profile_id,channel) FROM private.communication_preferences p WHERE profile_id IN (SELECT id FROM auth.users WHERE email IN ('solapath-qualification-v2-a17-a@example.invalid','solapath-qualification-v2-a17-b@example.invalid','solapath-qualification-v2-a17-c@example.invalid'))),'enrollments',(SELECT jsonb_agg(to_jsonb(e) ORDER BY profile_id) FROM private.communication_email_enrollments e WHERE profile_id IN (SELECT id FROM auth.users WHERE email IN ('solapath-qualification-v2-a17-a@example.invalid','solapath-qualification-v2-a17-b@example.invalid','solapath-qualification-v2-a17-c@example.invalid'))),'profile',(SELECT to_jsonb(p) FROM public.profiles p WHERE id=actor)) INTO after_state;
 IF NOT passed OR before_state IS DISTINCT FROM after_state OR EXISTS(SELECT 1 FROM private.communication_drafts WHERE id=draft) OR (SELECT count(*) FROM private.communication_audit_events)<>baseline_audit THEN RAISE EXCEPTION 'baseline_restoration_failed';END IF;
END $verify$;
SELECT 'synthetic_lifecycle_and_baseline_restoration_passed' AS result;
ROLLBACK;
