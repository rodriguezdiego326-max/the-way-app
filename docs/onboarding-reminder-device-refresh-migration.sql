-- REVIEW ONLY: do not apply or schedule sending as part of this code change.
-- Target: tmdozaxdvammarxsxjai after the reviewed reminder reconciliation.
-- Automatic refresh must never call enroll_onboarding_reminder: that RPC
-- deliberately restores withdrawn consent. This additive self-service RPC
-- updates ONLY an existing, enabled device while consent is still active.
-- It never inserts rows, restores consent, restarts clocks, re-enables a
-- device, takes an installation from another account, or changes rollout.
-- Apply as one tracked atomic migration when separately authorized.

CREATE OR REPLACE FUNCTION public.refresh_onboarding_reminder_device(
  p_installation_id uuid,
  p_token text,
  p_environment text,
  p_app_build integer,
  p_timezone text,
  p_app_language text
) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_consent boolean;
  v_status text;
  v_tz text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_installation_id IS NULL THEN
    RAISE EXCEPTION 'invalid_installation' USING ERRCODE = '22023';
  END IF;
  IF p_token IS NULL OR char_length(p_token) NOT BETWEEN 32 AND 255
     OR p_token !~ '^[0-9a-fA-F]+$' THEN
    RAISE EXCEPTION 'invalid_token' USING ERRCODE = '22023';
  END IF;
  IF p_environment IS NULL OR p_environment NOT IN ('sandbox', 'production') THEN
    RAISE EXCEPTION 'invalid_environment' USING ERRCODE = '22023';
  END IF;
  IF p_app_build IS NOT NULL AND (p_app_build < 1 OR p_app_build > 100000) THEN
    RAISE EXCEPTION 'invalid_build' USING ERRCODE = '22023';
  END IF;

  -- Same lock order as enrollment: account state, then installation, then
  -- device. Withdrawal updates this state row before disabling devices.
  -- Holding the row lock serializes this decision with withdrawal; if
  -- withdrawal wins, this refresh sees inactive consent and writes nothing.
  SELECT s.consent_active, s.status INTO v_consent, v_status
  FROM private.onboarding_reminder_state s
  WHERE s.user_id = v_uid
  FOR UPDATE;

  IF v_status = 'completed' OR EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = v_uid AND p.onboarding_completed = true
  ) THEN
    RETURN 'completed';
  END IF;
  IF v_consent IS DISTINCT FROM true OR v_status IS DISTINCT FROM 'enrolled' THEN
    RETURN 'not_enrolled';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'solapath:onboarding_reminder_device:' || p_installation_id::text, 0));

  SELECT z.name INTO v_tz FROM pg_catalog.pg_timezone_names z
  WHERE z.name = p_timezone LIMIT 1;

  -- Existing-device-only: a stale callback cannot undo sign-out, APNs
  -- invalidation, or another account's enrollment on this installation.
  UPDATE private.onboarding_reminder_devices d
  SET token = p_token,
      app_build = p_app_build,
      device_timezone = v_tz,
      registration_version = d.registration_version + 1,
      last_registered_at = now(),
      updated_at = now()
  WHERE d.user_id = v_uid AND d.installation_id = p_installation_id
    AND d.environment = p_environment
    AND d.enabled AND d.invalidated_at IS NULL;

  IF NOT FOUND THEN RETURN 'device_inactive'; END IF;

  UPDATE private.onboarding_reminder_state s
  SET app_language = CASE WHEN p_app_language = 'es' THEN 'es' ELSE 'en' END,
      updated_at = now()
  WHERE s.user_id = v_uid;

  RETURN 'refreshed';
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.refresh_onboarding_reminder_device(uuid, text, text, integer, text, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.refresh_onboarding_reminder_device(uuid, text, text, integer, text, text)
  TO authenticated;
