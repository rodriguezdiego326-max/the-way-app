-- REVIEW DRAFT ONLY. Target: tmdozaxdvammarxsxjai.
-- Apply as ONE atomic migration after review; no explicit BEGIN/COMMIT
-- when using apply_migration, which supplies its own transaction.
-- Installs an INACTIVE job. Does not create a secret or enable rollout.
DO $guard$
BEGIN
  IF (SELECT mode FROM private.onboarding_reminder_rollout WHERE id=1)
     IS DISTINCT FROM 'disabled' THEN
    RAISE EXCEPTION 'reminder_rollout_must_be_disabled';
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname='solapath-onboarding-reminder-hourly') THEN
    RAISE EXCEPTION 'reminder_job_already_exists';
  END IF;
  IF to_regprocedure('private.enqueue_onboarding_reminder_tick()') IS NOT NULL THEN
    RAISE EXCEPTION 'reminder_wrapper_already_exists';
  END IF;
  IF to_regprocedure('private.onboarding_reminder_temporary_quiet_override(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'remove_test_override_first';
  END IF;
END;
$guard$;

CREATE FUNCTION private.enqueue_onboarding_reminder_tick()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=''
AS $function$
DECLARE
  v_mode text;
  v_secret text;
  v_count bigint;
  v_request_id bigint;
BEGIN
  SELECT mode INTO v_mode FROM private.onboarding_reminder_rollout WHERE id=1;
  IF v_mode IS NULL OR v_mode NOT IN ('test_only','production') THEN
    RETURN NULL;
  END IF;
  -- Resolves only the dedicated secret; never returns or logs its value.
  SELECT count(*),min(decrypted_secret) INTO v_count,v_secret
  FROM vault.decrypted_secrets WHERE name='onboarding_reminder_push_secret';
  IF v_count<>1 OR v_secret IS NULL OR btrim(v_secret)='' THEN
    RAISE EXCEPTION 'reminder_sender_secret_missing_or_ambiguous';
  END IF;
  BEGIN
    SELECT net.http_post(
      url := 'https://tmdozaxdvammarxsxjai.supabase.co/functions/v1/push-onboarding-reminder',
      body := '{}'::jsonb,
      headers := jsonb_build_object('Content-Type','application/json','x-push-secret',v_secret),
      timeout_milliseconds := 120000
    ) INTO v_request_id;
  EXCEPTION WHEN OTHERS THEN
    -- Do not propagate raw network errors or request headers.
    RAISE EXCEPTION 'reminder_http_enqueue_failed';
  END;
  RETURN v_request_id;
END;
$function$;
REVOKE ALL ON FUNCTION private.enqueue_onboarding_reminder_tick()
FROM PUBLIC,anon,authenticated,service_role;
-- postgres owns and runs this wrapper; no client role needs execution.

DO $job$
DECLARE v_job_id bigint;
BEGIN
  v_job_id := cron.schedule(
    'solapath-onboarding-reminder-hourly',
    '0 * * * *',
    'SELECT private.enqueue_onboarding_reminder_tick();'
  );
  -- Scheduling and deactivation must commit atomically, never separately.
  PERFORM cron.alter_job(job_id := v_job_id, active := false);
END;
$job$;
