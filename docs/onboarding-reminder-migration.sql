-- ============================================================
-- Onboarding reminder enrollment — PROPOSED, NOT YET APPLIED
-- Review copy. Apply (if approved) via apply_migration only.
-- ============================================================
--
-- # Onboarding reminder (optional enrollment during onboarding)
--
-- 1. Purpose
--    Lets a signed-in user who is still inside onboarding opt in to at most
--    two "finish setup" push reminders, stored against auth.users.id so no
--    profile row is created and onboarding_completed is never touched.
--    Separate from activity push: push_preferences / push_devices are unused.
--
-- 2. New tables (private schema, RLS enabled, NO policies, NO client grants;
--    reachable only through the SECURITY DEFINER functions below)
--    - onboarding_reminder_state: one row per account. status:
--      'none' | 'enrolled' | 'withdrawn' | 'completed' (terminal).
--    - onboarding_reminder_devices: device tokens keyed by auth.users.id,
--      ON DELETE CASCADE. Cross-account installation reuse is invalidated at
--      enrollment so an old account's reminder cannot reach a new account's
--      device.
--    - onboarding_reminder_deliveries: claim ledger, UNIQUE (user_id,
--      reminder_stage). status: 'pending' | 'claimed' | 'accepted' |
--      'failed' | 'unknown'. attempts capped at 3 per stage.
--    - onboarding_reminder_test_accounts: allowlist for controlled device
--      tests (see prepare_onboarding_reminder_test).
--
-- 3. Client-reachable RPCs (public schema, authenticated only, owner resolved
--    from auth.uid(); never from a parameter). "Authenticated owner functions"
--    means SELF-SERVICE: every signed-in user manages only their OWN reminder
--    settings (consent, device, status, withdrawal). This is NOT an
--    APP_OWNER-only restriction — private.is_app_owner() and the owner-portal
--    MFA gate are deliberately NOT used here.
--    - enroll_onboarding_reminder: validates token/environment/build/timezone
--      server-side (timezone NULL when unknown/invalid). Active consent keeps
--      its original enrolled_at (no clock reset); re-enrollment after
--      withdrawal restarts the 24h clock but preserves attempt history and
--      the two-stage cap; 'completed' is terminal and refuses re-enrollment.
--    - withdraw_onboarding_reminder: account-wide; disables all devices.
--    - get_onboarding_reminder_status: minimal own-account status, no tokens.
--    - deregister_onboarding_reminder_device: called by the app while still
--      authenticated, before sign-out / account switch.
--
-- 4. Service-role-only RPCs for the edge function (EXECUTE revoked from
--    PUBLIC, anon AND authenticated)
--    - claim_onboarding_reminder_batch: lazy stage-row creation, terminal
--      completion transition, expired-lease recovery (expired in-flight
--      claims are recorded as 'unknown' = potentially sent), deterministic
--      one-device pick, quiet-hours filter (16:00-20:00 local; NULL timezone
--      defers), atomic claim with attempts increment and a fresh
--      attempt_token lease.
--    - record_onboarding_reminder_result: guarded by attempt_token and
--      status='claimed', so a stale worker can never overwrite a newer
--      attempt, and accepted rows are final.
--    - set_onboarding_reminder_test_account / prepare_onboarding_reminder_test:
--      controlled testing only; production timing rules are never changed
--      globally.
--
-- 5. Deliberately NOT in this migration
--    - No cron job, no Vault secret, no APNs scheduling. Scheduling and
--      automatic sending stay disabled until a compatible build exists and
--      device tests pass (separate enablement migration later).
--    - No changes to push_preferences, push_devices, profiles, or any
--      existing owner-portal function.
--
-- 6. Timing rules
--    - First reminder >= 24h after enrolled_at. Stage 2 >= 7 days after the
--      first ACCEPTED stage-1 send; never after a failed/unknown terminal
--      stage 1 (conservative stop). APNs 200 is 'accepted', never "delivered".
--      Ambiguous outcomes ('unknown') can still produce a duplicate delivery;
--      collapse IDs are set but not relied upon.

CREATE TABLE IF NOT EXISTS private.onboarding_reminder_state (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  consent_active boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'none'
    CHECK (status IN ('none','enrolled','withdrawn','completed')),
  enrolled_at timestamptz,
  withdrawn_at timestamptz,
  completed_at timestamptz,
  app_language text NOT NULL DEFAULT 'en' CHECK (app_language IN ('en','es')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS private.onboarding_reminder_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  installation_id uuid NOT NULL,
  token text NOT NULL,
  environment text NOT NULL CHECK (environment IN ('sandbox','production')),
  app_build integer CHECK (app_build IS NULL OR (app_build >= 1 AND app_build <= 100000)),
  device_timezone text,
  enabled boolean NOT NULL DEFAULT true,
  invalidated_at timestamptz,
  last_registered_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, installation_id, environment)
);
CREATE INDEX IF NOT EXISTS onboarding_reminder_devices_user_enabled_idx
  ON private.onboarding_reminder_devices (user_id, enabled);

CREATE TABLE IF NOT EXISTS private.onboarding_reminder_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reminder_stage smallint NOT NULL CHECK (reminder_stage IN (1,2)),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','claimed','accepted','failed','unknown')),
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts >= 0 AND attempts <= 3),
  attempt_token uuid,
  device_id uuid REFERENCES private.onboarding_reminder_devices(id) ON DELETE SET NULL,
  claimed_at timestamptz,
  lease_expires_at timestamptz,
  resolved_at timestamptz,
  apns_id text,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, reminder_stage)
);
CREATE INDEX IF NOT EXISTS onboarding_reminder_deliveries_claim_idx
  ON private.onboarding_reminder_deliveries (status, created_at);

CREATE TABLE IF NOT EXISTS private.onboarding_reminder_test_accounts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  added_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.onboarding_reminder_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.onboarding_reminder_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.onboarding_reminder_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.onboarding_reminder_test_accounts ENABLE ROW LEVEL SECURITY;
-- No policies and no grants: direct client access is denied; only the
-- SECURITY DEFINER functions below touch these tables.

-- ============================================================
-- Client-reachable RPCs (owner resolved from auth.uid())
-- ============================================================

CREATE OR REPLACE FUNCTION public.enroll_onboarding_reminder(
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
  v_tz text;
  v_lang text;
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
  IF p_environment IS NULL OR p_environment NOT IN ('sandbox','production') THEN
    RAISE EXCEPTION 'invalid_environment' USING ERRCODE = '22023';
  END IF;
  IF p_app_build IS NOT NULL AND (p_app_build < 1 OR p_app_build > 100000) THEN
    RAISE EXCEPTION 'invalid_build' USING ERRCODE = '22023';
  END IF;

  -- Server-side timezone validation: unknown or invalid stores NULL and the
  -- account's pushes are deferred (in-app experience only).
  v_tz := NULL;
  IF p_timezone IS NOT NULL AND p_timezone <> '' THEN
    SELECT name INTO v_tz FROM pg_catalog.pg_timezone_names
    WHERE name = p_timezone LIMIT 1;
  END IF;

  v_lang := 'en';
  IF p_app_language = 'es' THEN v_lang := 'es'; END IF;

  INSERT INTO private.onboarding_reminder_state
    (user_id, consent_active, status, enrolled_at, app_language)
  VALUES (v_uid, true, 'enrolled', now(), v_lang)
  ON CONFLICT (user_id) DO UPDATE
    SET consent_active = true,
        app_language = EXCLUDED.app_language,
        -- Active consent keeps its original clock; only a state that is not
        -- currently enrolled (withdrawn/none) restarts the 24h waiting
        -- period. Attempt history lives in deliveries and is never reset.
        enrolled_at = CASE
          WHEN onboarding_reminder_state.status = 'enrolled'
               AND onboarding_reminder_state.consent_active
            THEN onboarding_reminder_state.enrolled_at
          ELSE now() END,
        status = CASE
          WHEN onboarding_reminder_state.status = 'completed' THEN 'completed'
          ELSE 'enrolled' END,
        updated_at = now()
    WHERE onboarding_reminder_state.status <> 'completed';

  IF NOT FOUND THEN
    RETURN 'completed';
  END IF;

  -- This installation must not stay registered to a different account.
  UPDATE private.onboarding_reminder_devices
  SET enabled = false, invalidated_at = now(), updated_at = now()
  WHERE installation_id = p_installation_id
    AND environment = p_environment
    AND user_id <> v_uid
    AND enabled;

  INSERT INTO private.onboarding_reminder_devices
    (user_id, installation_id, token, environment, app_build, device_timezone,
     enabled, last_registered_at)
  VALUES (v_uid, p_installation_id, p_token, p_environment, p_app_build, v_tz,
          true, now())
  ON CONFLICT (user_id, installation_id, environment) DO UPDATE
    SET token = EXCLUDED.token,
        app_build = EXCLUDED.app_build,
        device_timezone = EXCLUDED.device_timezone,
        enabled = true,
        invalidated_at = NULL,
        last_registered_at = now(),
        updated_at = now();

  RETURN (SELECT status FROM private.onboarding_reminder_state
          WHERE user_id = v_uid);
END;
$function$;

CREATE OR REPLACE FUNCTION public.withdraw_onboarding_reminder()
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  UPDATE private.onboarding_reminder_state
  SET consent_active = false,
      status = CASE WHEN status = 'completed' THEN 'completed' ELSE 'withdrawn' END,
      withdrawn_at = now(),
      updated_at = now()
  WHERE user_id = v_uid;

  -- Account-wide withdrawal: no device of this account may be reminded.
  UPDATE private.onboarding_reminder_devices
  SET enabled = false, invalidated_at = now(), updated_at = now()
  WHERE user_id = v_uid AND enabled;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_onboarding_reminder_status()
RETURNS TABLE (consent_active boolean, state_status text, enrolled_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT s.consent_active, s.status, s.enrolled_at
  FROM private.onboarding_reminder_state s
  WHERE s.user_id = (SELECT auth.uid())
$function$;

-- Called by the app while still authenticated, before sign-out or account
-- switch on the same installation.
CREATE OR REPLACE FUNCTION public.deregister_onboarding_reminder_device(
  p_installation_id uuid
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_installation_id IS NULL THEN
    RAISE EXCEPTION 'invalid_installation' USING ERRCODE = '22023';
  END IF;

  UPDATE private.onboarding_reminder_devices
  SET enabled = false, invalidated_at = now(), updated_at = now()
  WHERE user_id = v_uid
    AND installation_id = p_installation_id
    AND enabled;
END;
$function$;

-- ============================================================
-- Service-role-only RPCs (edge function transport; private schema stays
-- unexposed through the client API)
-- ============================================================

CREATE OR REPLACE FUNCTION public.claim_onboarding_reminder_batch(
  p_lease_seconds integer DEFAULT 120,
  p_max integer DEFAULT 50
) RETURNS TABLE (
  delivery_id uuid,
  user_id uuid,
  reminder_stage smallint,
  attempt_token uuid,
  device_token text,
  environment text,
  device_timezone text,
  app_language text
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  -- Terminal transition: onboarding completed permanently ends the sequence.
  UPDATE private.onboarding_reminder_state s
  SET status = 'completed', consent_active = false,
      completed_at = now(), updated_at = now()
  WHERE s.status = 'enrolled'
    AND EXISTS (SELECT 1 FROM public.profiles p
                WHERE p.id = s.user_id AND p.onboarding_completed = true);

  -- Recover expired leases. An expired in-flight claim is potentially sent,
  -- so the attempt is recorded as 'unknown', not retried silently; it still
  -- counts against the 3-attempt cap.
  UPDATE private.onboarding_reminder_deliveries d
  SET status = 'unknown', resolved_at = now()
  WHERE d.status = 'claimed' AND d.lease_expires_at < now();

  -- Lazy stage-row creation: stage 1 at 24h after enrollment, stage 2 at
  -- 7 days after the first ACCEPTED stage-1 send.
  INSERT INTO private.onboarding_reminder_deliveries (user_id, reminder_stage, status)
  SELECT s.user_id, 1, 'pending'
  FROM private.onboarding_reminder_state s
  WHERE s.status = 'enrolled' AND s.consent_active
    AND s.enrolled_at IS NOT NULL
    AND now() >= s.enrolled_at + interval '24 hours'
    AND NOT EXISTS (SELECT 1 FROM private.onboarding_reminder_deliveries d
                    WHERE d.user_id = s.user_id AND d.reminder_stage = 1)
  ON CONFLICT (user_id, reminder_stage) DO NOTHING;

  INSERT INTO private.onboarding_reminder_deliveries (user_id, reminder_stage, status)
  SELECT d.user_id, 2, 'pending'
  FROM private.onboarding_reminder_deliveries d
  WHERE d.reminder_stage = 1 AND d.status = 'accepted'
    AND d.resolved_at IS NOT NULL
    AND d.resolved_at <= now() - interval '7 days'
    AND EXISTS (SELECT 1 FROM private.onboarding_reminder_state s
                WHERE s.user_id = d.user_id
                  AND s.status = 'enrolled' AND s.consent_active)
    AND NOT EXISTS (SELECT 1 FROM private.onboarding_reminder_deliveries d2
                    WHERE d2.user_id = d.user_id AND d2.reminder_stage = 2)
  ON CONFLICT (user_id, reminder_stage) DO NOTHING;

  RETURN QUERY
  WITH picked AS (
    SELECT d.id AS delivery_id,
           (SELECT dv.id
            FROM private.onboarding_reminder_devices dv
            WHERE dv.user_id = d.user_id
              AND dv.enabled
              AND dv.invalidated_at IS NULL
              -- Quiet hours: 16:00-20:00 local. NULL/invalid timezone defers.
              AND dv.device_timezone IS NOT NULL
              AND EXTRACT(hour FROM (now() AT TIME ZONE dv.device_timezone))
                  BETWEEN 16 AND 19
            ORDER BY dv.last_registered_at DESC, dv.installation_id
            LIMIT 1) AS device_id
    FROM private.onboarding_reminder_deliveries d
    JOIN private.onboarding_reminder_state s ON s.user_id = d.user_id
    WHERE s.status = 'enrolled' AND s.consent_active
      AND NOT EXISTS (SELECT 1 FROM public.profiles p
                      WHERE p.id = d.user_id AND p.onboarding_completed = true)
      AND (d.status = 'pending'
           OR (d.status IN ('failed','unknown') AND d.attempts < 3))
    ORDER BY d.created_at
    LIMIT LEAST(GREATEST(COALESCE(p_max, 50), 1), 200)
    FOR UPDATE OF d SKIP LOCKED
  ),
  claimed AS (
    UPDATE private.onboarding_reminder_deliveries d
    SET status = 'claimed',
        attempts = d.attempts + 1,
        attempt_token = gen_random_uuid(),
        claimed_at = now(),
        lease_expires_at = now()
          + make_interval(secs => GREATEST(COALESCE(p_lease_seconds, 120), 30)),
        resolved_at = NULL,
        apns_id = NULL,
        error_code = NULL,
        device_id = picked.device_id
    FROM picked
    WHERE d.id = picked.delivery_id
      AND d.attempts < 3
      AND picked.device_id IS NOT NULL
    RETURNING d.id, d.user_id, d.reminder_stage, d.attempt_token, d.device_id
  )
  SELECT c.id, c.user_id, c.reminder_stage, c.attempt_token,
         dv.token, dv.environment, dv.device_timezone, s.app_language
  FROM claimed c
  JOIN private.onboarding_reminder_devices dv ON dv.id = c.device_id
  JOIN private.onboarding_reminder_state s ON s.user_id = c.user_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_onboarding_reminder_result(
  p_delivery_id uuid,
  p_attempt_token uuid,
  p_status text,
  p_apns_id text,
  p_error_code text,
  p_invalidate_device boolean DEFAULT false
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_device uuid;
BEGIN
  IF p_delivery_id IS NULL OR p_attempt_token IS NULL THEN
    RAISE EXCEPTION 'invalid_arguments' USING ERRCODE = '22023';
  END IF;
  IF p_status NOT IN ('accepted','failed','unknown') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;

  -- Lease-token guard: a stale worker's token no longer matches once a newer
  -- attempt has claimed the row, so it cannot overwrite a newer result.
  -- Rows already 'accepted' are final and can never be overwritten.
  UPDATE private.onboarding_reminder_deliveries d
  SET status = p_status,
      apns_id = p_apns_id,
      error_code = p_error_code,
      resolved_at = CASE WHEN p_status = 'accepted' THEN now() ELSE d.resolved_at END,
      lease_expires_at = NULL
  WHERE d.id = p_delivery_id
    AND d.attempt_token = p_attempt_token
    AND d.status = 'claimed';

  IF NOT FOUND THEN RETURN; END IF;

  IF p_invalidate_device THEN
    SELECT device_id INTO v_device
    FROM private.onboarding_reminder_deliveries WHERE id = p_delivery_id;
    UPDATE private.onboarding_reminder_devices
    SET enabled = false, invalidated_at = now(), updated_at = now()
    WHERE id = v_device;
  END IF;
END;
$function$;

-- ============================================================
-- Controlled testing helpers (service-role only; production timing rules
-- are never shortened globally — only explicitly allowlisted accounts can
-- have their enrolled_at backdated for device tests)
-- ============================================================

CREATE OR REPLACE FUNCTION public.set_onboarding_reminder_test_account(
  p_user_id uuid,
  p_allowed boolean
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'invalid_arguments' USING ERRCODE = '22023';
  END IF;
  IF p_allowed THEN
    INSERT INTO private.onboarding_reminder_test_accounts (user_id)
    VALUES (p_user_id)
    ON CONFLICT (user_id) DO NOTHING;
  ELSE
    DELETE FROM private.onboarding_reminder_test_accounts
    WHERE user_id = p_user_id;
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.prepare_onboarding_reminder_test(
  p_user_id uuid,
  p_enrolled_at timestamptz
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF p_user_id IS NULL OR p_enrolled_at IS NULL THEN
    RAISE EXCEPTION 'invalid_arguments' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM private.onboarding_reminder_test_accounts
                 WHERE user_id = p_user_id) THEN
    RAISE EXCEPTION 'not_a_test_account' USING ERRCODE = '42501';
  END IF;

  UPDATE private.onboarding_reminder_state
  SET enrolled_at = p_enrolled_at, updated_at = now()
  WHERE user_id = p_user_id AND status = 'enrolled' AND consent_active;
END;
$function$;

-- ============================================================
-- Privileges
-- ============================================================

REVOKE EXECUTE ON FUNCTION public.enroll_onboarding_reminder(uuid,text,text,integer,text,text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.withdraw_onboarding_reminder() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_onboarding_reminder_status() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.deregister_onboarding_reminder_device(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enroll_onboarding_reminder(uuid,text,text,integer,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.withdraw_onboarding_reminder() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_onboarding_reminder_status() TO authenticated;
GRANT EXECUTE ON FUNCTION public.deregister_onboarding_reminder_device(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.claim_onboarding_reminder_batch(integer,integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.record_onboarding_reminder_result(uuid,uuid,text,text,text,boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_onboarding_reminder_test_account(uuid,boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.prepare_onboarding_reminder_test(uuid,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_onboarding_reminder_batch(integer,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_onboarding_reminder_result(uuid,uuid,text,text,text,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_onboarding_reminder_test_account(uuid,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.prepare_onboarding_reminder_test(uuid,timestamptz) TO service_role;
