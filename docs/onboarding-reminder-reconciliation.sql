-- ============================================================
-- Onboarding reminder reconciliation — PROPOSED, NOT YET APPLIED
-- Review copy. If approved, apply via apply_migration only.
-- ============================================================
--
-- # Reconcile the applied onboarding-reminder foundation with the
--   reviewed docs/onboarding-reminder-migration.sql
--
-- 1. Why this migration exists
--    The tracked migration 20261202072839_20261202090000_onboarding_reminder_
--    foundation.sql.sql applied a materially different draft of the v5 design:
--    different function signatures, weaker validation, a swapped device RPC,
--    missing columns/checks, and one unreviewed private helper. This migration
--    restores the reviewed implementation on top of the applied one without
--    rewriting history.
--
-- 2. Preconditions (abort, apply nothing, change nothing)
--    - Rollout row must be 'disabled'.
--    - All four reminder data tables must be empty (state, devices,
--      deliveries, test accounts). With zero rows, column/type/constraint
--      changes cannot lose data; this abort guard makes that guarantee
--      explicit at apply time. (Rows in onboarding_reminder_rollout itself
--      are expected and preserved.)
--
-- 3. What changes (see the accompanying difference report)
--    A. Tables: withdrawn_at column; app_language CHECK + NOT NULL DEFAULT;
--       app_build CHECK; installation_id text -> uuid (safe only while the
--       table is empty); rollout.id integer -> smallint; reviewed indexes
--       replace the divergent ones.
--    B. Functions: all 10 reviewed definitions replace the applied set
--       (identical signatures where the reviewed design has them; the
--       swapped set_onboarding_reminder_device_enabled(boolean) and the
--       prepare/get_status/claim signature differences are reconciled).
--       deregister_onboarding_reminder_device(uuid) is restored.
--    C. Removals: set_onboarding_reminder_device_enabled(boolean) and
--       private.onboarding_reminder_state_for_caller() — both verified
--       dependency-free (no callers, no views/triggers/defaults reference
--       them) and dropped with exact signatures, never CASCADE.
--    D. Privileges: the reviewed REVOKE/GRANT block is re-issued so the
--       privilege matrix matches the reviewed file exactly.
--
-- 4. Deliberately unchanged
--    - The rollout row (id=1, mode='disabled') is preserved.
--    - RLS stays enabled on all five tables; no policies are added.
--    - No cron job, secret, edge function, or rollout-mode change.
--    - Historical migrations are not rewritten.
--
-- 5. Known not-equivalent surface (documented, not fixable by ALTER)
--    - ON CONFLICT (user_id, installation_id, environment) constraint names
--      differ (live: _key suffixes created by the applied draft vs reviewed
--      inline UNIQUE names). Equivalent behavior; renaming constraints on a
--      live table is skipped to keep this migration minimal.
--    - The reviewed file's 27-line prose header comment (function-doc prose
--      inside the migration file only; no runtime effect).
--
-- 6. Untested here (validated locally only; see difference report)
--    - Managed-Supabase apply behavior (plpgsql_check validation, Data API
--      exposure of changed function signatures) is unverified until a real
--      apply is approved.
--    - True concurrency remains unverified (harness is single-connection).

-- ============================================================
-- Section 0: Preconditions — abort the whole migration if violated
-- ============================================================
DO $preconditions$
DECLARE
  v_mode text;
  v_rows bigint;
BEGIN
  SELECT mode INTO v_mode FROM private.onboarding_reminder_rollout WHERE id = 1;
  IF v_mode IS DISTINCT FROM 'disabled' THEN
    RAISE EXCEPTION 'precondition_failed: rollout mode is %, expected disabled',
      COALESCE(v_mode, 'NULL') USING ERRCODE = '55006';
  END IF;

  SELECT (SELECT count(*) FROM private.onboarding_reminder_state)
       + (SELECT count(*) FROM private.onboarding_reminder_devices)
       + (SELECT count(*) FROM private.onboarding_reminder_deliveries)
       + (SELECT count(*) FROM private.onboarding_reminder_test_accounts)
  INTO v_rows;
  IF v_rows <> 0 THEN
    RAISE EXCEPTION 'precondition_failed: % reminder data rows exist, expected 0 (aborting to protect data)',
      v_rows USING ERRCODE = '55006';
  END IF;
END;
$preconditions$;

-- ============================================================
-- Section A: Table corrections (safe: all data tables are empty)
-- ============================================================

-- A1. state: withdrawn_at column, reviewed app_language rule.
ALTER TABLE private.onboarding_reminder_state
  ADD COLUMN IF NOT EXISTS withdrawn_at timestamptz;
ALTER TABLE private.onboarding_reminder_state
  ALTER COLUMN app_language SET DEFAULT 'en';
ALTER TABLE private.onboarding_reminder_state
  ALTER COLUMN app_language SET NOT NULL;
ALTER TABLE private.onboarding_reminder_state
  DROP CONSTRAINT IF EXISTS onboarding_reminder_state_app_language_check;
ALTER TABLE private.onboarding_reminder_state
  ADD CONSTRAINT onboarding_reminder_state_app_language_check
  CHECK (app_language IN ('en','es'));

-- A2. devices: installation_id text -> uuid; app_build range check.
--     Empty-table precondition above makes the USING cast safe.
ALTER TABLE private.onboarding_reminder_devices
  ALTER COLUMN installation_id SET DATA TYPE uuid
  USING installation_id::uuid;
ALTER TABLE private.onboarding_reminder_devices
  DROP CONSTRAINT IF EXISTS onboarding_reminder_devices_app_build_check;
ALTER TABLE private.onboarding_reminder_devices
  ADD CONSTRAINT onboarding_reminder_devices_app_build_check
  CHECK (app_build IS NULL OR (app_build >= 1 AND app_build <= 100000));

-- A2b. deliveries: restore the reviewed failure_kind CHECK wording (the
--      applied draft added a redundant "IS NULL OR" branch; semantically
--      identical, normalized here so the constraint text matches exactly).
ALTER TABLE private.onboarding_reminder_deliveries
  DROP CONSTRAINT IF EXISTS onboarding_reminder_deliveries_failure_kind_check;
ALTER TABLE private.onboarding_reminder_deliveries
  ADD CONSTRAINT onboarding_reminder_deliveries_failure_kind_check
  CHECK (failure_kind IN ('retryable','permanent'));

-- A3. rollout: id integer -> smallint, restored DEFAULT 1 (single row, id=1;
--      the seed inserted explicitly, so the live column lacks the default).
ALTER TABLE private.onboarding_reminder_rollout
  ALTER COLUMN id SET DATA TYPE smallint;
ALTER TABLE private.onboarding_reminder_rollout
  ALTER COLUMN id SET DEFAULT 1;

-- A4. Indexes: replace the applied draft's indexes with the reviewed ones.
DROP INDEX IF EXISTS private.idx_onboarding_reminder_devices_user;
DROP INDEX IF EXISTS private.idx_onboarding_reminder_devices_token;
CREATE INDEX IF NOT EXISTS onboarding_reminder_devices_user_enabled_idx
  ON private.onboarding_reminder_devices (user_id, enabled);
DROP INDEX IF EXISTS private.idx_onboarding_reminder_deliveries_user;
DROP INDEX IF EXISTS private.idx_onboarding_reminder_deliveries_status;
CREATE INDEX IF NOT EXISTS onboarding_reminder_deliveries_claim_idx
  ON private.onboarding_reminder_deliveries (status, created_at);

-- ============================================================
-- Section B: Remove unreviewed objects (dependency-free, exact
-- signatures, no CASCADE — verified in the reconciliation)
-- ============================================================
DROP FUNCTION IF EXISTS public.set_onboarding_reminder_device_enabled(boolean);
DROP FUNCTION IF EXISTS private.onboarding_reminder_state_for_caller();

-- The applied draft's signatures/return types cannot be replaced in place
-- (CREATE OR REPLACE cannot change identity arguments or the return type),
-- so these are dropped here and recreated with the reviewed definitions in
-- Section C:
DROP FUNCTION IF EXISTS public.enroll_onboarding_reminder(text,text,text,integer,text,text);
DROP FUNCTION IF EXISTS public.prepare_onboarding_reminder_test(uuid,numeric);
DROP FUNCTION IF EXISTS public.get_onboarding_reminder_status();
-- The applied draft swapped claim's parameter names (p_max first); CREATE
-- OR REPLACE cannot rename input parameters, so the old signature is
-- dropped and the reviewed one recreated.
DROP FUNCTION IF EXISTS public.claim_onboarding_reminder_batch(integer,integer);
-- Same applied-draft parameter rename (p_allow vs reviewed p_allowed).
DROP FUNCTION IF EXISTS public.set_onboarding_reminder_test_account(uuid,boolean);

-- ============================================================
-- Section C: Reviewed function definitions (verbatim from
-- docs/onboarding-reminder-migration.sql lines 211-903)
-- ============================================================

-- C1. enroll_onboarding_reminder (reviewed signature: uuid installation)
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

  -- A completed account is never newly enrolled: checked HERE, not left to
  -- the next claim batch.
  IF EXISTS (SELECT 1 FROM public.profiles p
             WHERE p.id = v_uid AND p.onboarding_completed = true) THEN
    RETURN 'completed';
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

  -- Serialize every registration decision for this installation.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'solapath:onboarding_reminder_device:' || p_installation_id::text, 0));

  -- This installation must not stay registered to a different account.
  UPDATE private.onboarding_reminder_devices
  SET enabled = false, invalidated_at = now(), updated_at = now()
  WHERE installation_id = p_installation_id
    AND environment = p_environment
    AND user_id <> v_uid
    AND enabled;

  INSERT INTO private.onboarding_reminder_devices
    (user_id, installation_id, token, environment, app_build, device_timezone,
     registration_version, enabled, last_registered_at)
  VALUES (v_uid, p_installation_id, p_token, p_environment, p_app_build, v_tz,
          1, true, now())
  ON CONFLICT (user_id, installation_id, environment) DO UPDATE
    SET token = EXCLUDED.token,
        app_build = EXCLUDED.app_build,
        device_timezone = EXCLUDED.device_timezone,
        registration_version = private.onboarding_reminder_devices.registration_version + 1,
        enabled = true,
        invalidated_at = NULL,
        last_registered_at = now(),
        updated_at = now();

  RETURN (SELECT status FROM private.onboarding_reminder_state
          WHERE user_id = v_uid);
END;
$function$;

-- C2. withdraw_onboarding_reminder (preserves completed; records withdrawn_at)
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

-- C3. get_onboarding_reminder_status (reviewed output columns)
CREATE OR REPLACE FUNCTION public.get_onboarding_reminder_status()
RETURNS TABLE (consent_active boolean, state_status text, enrolled_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT s.consent_active, s.status, s.enrolled_at
  FROM private.onboarding_reminder_state s
  WHERE s.user_id = (SELECT auth.uid())
$function$;

-- C4. deregister_onboarding_reminder_device (restored reviewed RPC)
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

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'solapath:onboarding_reminder_device:' || p_installation_id::text, 0));

  UPDATE private.onboarding_reminder_devices
  SET enabled = false, invalidated_at = now(), updated_at = now()
  WHERE user_id = v_uid
    AND installation_id = p_installation_id
    AND enabled;
END;
$function$;

-- C5. claim_onboarding_reminder_batch (reviewed parameter order:
--     p_lease_seconds first, p_max second)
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
DECLARE
  v_mode text;
BEGIN
  SELECT mode INTO v_mode FROM private.onboarding_reminder_rollout WHERE id = 1;

  IF v_mode IS NULL OR v_mode = 'disabled' THEN
    -- Still recover expired leases for bookkeeping; no new claims, no sends.
    UPDATE private.onboarding_reminder_deliveries d
    SET status = 'unknown',
        resolved_at = now(),
        failure_kind = 'retryable',
        next_retry_at = now() + CASE d.attempts
          WHEN 1 THEN interval '5 minutes'
          WHEN 2 THEN interval '30 minutes'
          ELSE interval '4 hours' END
    WHERE d.status = 'claimed' AND d.lease_expires_at < now();
    RETURN;
  END IF;

  -- Terminal transition: onboarding completed permanently ends the sequence.
  UPDATE private.onboarding_reminder_state s
  SET status = 'completed', consent_active = false,
      completed_at = now(), updated_at = now()
  WHERE s.status = 'enrolled'
    AND EXISTS (SELECT 1 FROM public.profiles p
                WHERE p.id = s.user_id AND p.onboarding_completed = true);

  -- Recover expired leases.
  UPDATE private.onboarding_reminder_deliveries d
  SET status = 'unknown',
      resolved_at = now(),
      failure_kind = 'retryable',
      next_retry_at = now() + CASE d.attempts
        WHEN 1 THEN interval '5 minutes'
        WHEN 2 THEN interval '30 minutes'
        ELSE interval '4 hours' END
  WHERE d.status = 'claimed' AND d.lease_expires_at < now();

  -- Lazy stage-row creation.
  INSERT INTO private.onboarding_reminder_deliveries (user_id, reminder_stage, status)
  SELECT s.user_id, 1, 'pending'
  FROM private.onboarding_reminder_state s
  WHERE s.status = 'enrolled' AND s.consent_active
    AND s.enrolled_at IS NOT NULL
    AND now() >= s.enrolled_at + interval '24 hours'
    AND NOT EXISTS (SELECT 1 FROM private.onboarding_reminder_deliveries d
                    WHERE d.user_id = s.user_id AND d.reminder_stage = 1)
  ON CONFLICT DO NOTHING;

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
  ON CONFLICT DO NOTHING;

  RETURN QUERY
  WITH candidates AS (
    SELECT d.id AS delivery_id,
           d.user_id,
           d.reminder_stage,
           dv.device_id,
           dv.registration_version
    FROM private.onboarding_reminder_deliveries d
    JOIN private.onboarding_reminder_state s ON s.user_id = d.user_id
    CROSS JOIN LATERAL (
      SELECT dv.id AS device_id, dv.registration_version
      FROM private.onboarding_reminder_devices dv
      WHERE dv.user_id = d.user_id
        AND dv.enabled
        AND dv.invalidated_at IS NULL
        AND dv.device_timezone IS NOT NULL
        AND EXTRACT(hour FROM (now() AT TIME ZONE dv.device_timezone))
            BETWEEN 16 AND 19
      ORDER BY dv.last_registered_at DESC, dv.installation_id
      LIMIT 1
    ) dv
    WHERE s.status = 'enrolled' AND s.consent_active
      AND s.enrolled_at IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.profiles p
                      WHERE p.id = d.user_id AND p.onboarding_completed = true)
      -- Fail-closed rollout permission (reviewed candidate predicate).
      AND ((SELECT v_mode) = 'production'
           OR ((SELECT v_mode) = 'test_only'
               AND EXISTS (SELECT 1 FROM private.onboarding_reminder_test_accounts t
                           WHERE t.user_id = s.user_id)))
      AND d.attempts < 3
      AND (d.status = 'pending'
           OR (d.status = 'failed' AND d.failure_kind = 'retryable'
               AND d.next_retry_at IS NOT NULL AND d.next_retry_at <= now())
           OR (d.status = 'unknown'
               AND d.next_retry_at IS NOT NULL AND d.next_retry_at <= now()))
      AND CASE d.reminder_stage
            WHEN 1 THEN now() >= s.enrolled_at + interval '24 hours'
            WHEN 2 THEN now() >= s.enrolled_at + interval '24 hours'
                 AND EXISTS (
              SELECT 1 FROM private.onboarding_reminder_deliveries d1
              WHERE d1.user_id = d.user_id AND d1.reminder_stage = 1
                AND d1.status = 'accepted'
                AND d1.resolved_at IS NOT NULL
                AND now() >= d1.resolved_at + interval '7 days')
          END
      AND dv.device_id IS NOT NULL
    ORDER BY d.created_at, d.user_id, d.reminder_stage
    LIMIT LEAST(GREATEST(COALESCE(p_max, 50), 1), 200)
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
        failure_kind = NULL,
        next_retry_at = NULL,
        apns_id = NULL,
        error_code = NULL,
        device_id = c.device_id,
        device_registration_version = c.registration_version
    FROM candidates c
    JOIN private.onboarding_reminder_state s2 ON s2.user_id = c.user_id
    JOIN private.onboarding_reminder_devices dv2 ON dv2.id = c.device_id
    WHERE d.id = c.delivery_id
      -- Fail-closed rollout permission (reviewed claim-UPDATE predicate).
      AND ((SELECT r.mode FROM private.onboarding_reminder_rollout r
            WHERE r.id = 1) = 'production'
           OR ((SELECT r2.mode FROM private.onboarding_reminder_rollout r2
                WHERE r2.id = 1) = 'test_only'
               AND EXISTS (SELECT 1 FROM private.onboarding_reminder_test_accounts t
                           WHERE t.user_id = d.user_id)))
      AND s2.status = 'enrolled' AND s2.consent_active
      AND s2.enrolled_at IS NOT NULL
      AND now() >= s2.enrolled_at + interval '24 hours'
      AND NOT EXISTS (SELECT 1 FROM public.profiles p
                      WHERE p.id = d.user_id AND p.onboarding_completed = true)
      AND dv2.enabled AND dv2.invalidated_at IS NULL
      AND dv2.registration_version = c.registration_version
      AND dv2.device_timezone IS NOT NULL
      AND EXTRACT(hour FROM (now() AT TIME ZONE dv2.device_timezone))
            BETWEEN 16 AND 19
      AND d.attempts < 3
      AND (d.status = 'pending'
           OR (d.status = 'failed' AND d.failure_kind = 'retryable'
               AND d.next_retry_at IS NOT NULL AND d.next_retry_at <= now())
           OR (d.status = 'unknown'
               AND d.next_retry_at IS NOT NULL AND d.next_retry_at <= now()))
      AND CASE d.reminder_stage
            WHEN 2 THEN EXISTS (
              SELECT 1 FROM private.onboarding_reminder_deliveries d1
              WHERE d1.user_id = d.user_id AND d1.reminder_stage = 1
                AND d1.status = 'accepted'
                AND d1.resolved_at IS NOT NULL
                AND now() >= d1.resolved_at + interval '7 days')
            ELSE true END
    RETURNING d.id, d.user_id, d.reminder_stage, d.attempt_token, d.device_id
  )
  SELECT c.id, c.user_id, c.reminder_stage, c.attempt_token,
         dv.token, dv.environment, dv.device_timezone, s.app_language
  FROM claimed c
  JOIN private.onboarding_reminder_devices dv ON dv.id = c.device_id
  JOIN private.onboarding_reminder_state s ON s.user_id = c.user_id;
END;
$function$;

-- C6. authorize_onboarding_reminder_dispatch (reviewed definition)
CREATE OR REPLACE FUNCTION public.authorize_onboarding_reminder_dispatch(
  p_delivery_id uuid,
  p_attempt_token uuid
) RETURNS TABLE (
  device_token text,
  environment text,
  device_timezone text,
  app_language text,
  registration_version integer
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_mode text;
  v_uid uuid;
  v_stage smallint;
  v_claimed_token uuid;
  v_status text;
  v_lease timestamptz;
  v_claimed_version integer;
  v_device_id uuid;
  v_consent boolean;
  v_state_status text;
  v_enrolled_at timestamptz;
  v_lang text;
  v_dev_enabled boolean;
  v_dev_invalidated timestamptz;
  v_dev_version integer;
  v_dev_token text;
  v_dev_env text;
  v_dev_tz text;
BEGIN
  SELECT mode INTO v_mode FROM private.onboarding_reminder_rollout WHERE id = 1;
  IF v_mode IS NULL OR v_mode = 'disabled' THEN
    RAISE EXCEPTION 'dispatch_refused_rollout_disabled' USING ERRCODE = '22023';
  END IF;

  SELECT d.user_id, d.reminder_stage, d.attempt_token, d.status,
         d.lease_expires_at, d.device_registration_version, d.device_id
  INTO v_uid, v_stage, v_claimed_token, v_status, v_lease,
       v_claimed_version, v_device_id
  FROM private.onboarding_reminder_deliveries d
  WHERE d.id = p_delivery_id;
  IF NOT FOUND
     OR v_status IS DISTINCT FROM 'claimed'
     OR v_claimed_token IS DISTINCT FROM p_attempt_token
     OR v_lease IS NULL OR v_lease < now() THEN
    RAISE EXCEPTION 'dispatch_refused_stale_claim' USING ERRCODE = '22023';
  END IF;

  SELECT s.consent_active, s.status, s.enrolled_at, s.app_language
  INTO v_consent, v_state_status, v_enrolled_at, v_lang
  FROM private.onboarding_reminder_state s
  WHERE s.user_id = v_uid;
  IF NOT FOUND OR NOT v_consent OR v_state_status <> 'enrolled' THEN
    RAISE EXCEPTION 'dispatch_refused_consent_lost' USING ERRCODE = '22023';
  END IF;
  IF v_mode = 'test_only' AND NOT EXISTS (
       SELECT 1 FROM private.onboarding_reminder_test_accounts t
       WHERE t.user_id = v_uid) THEN
    RAISE EXCEPTION 'dispatch_refused_not_allowlisted' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles p
             WHERE p.id = v_uid AND p.onboarding_completed = true) THEN
    RAISE EXCEPTION 'dispatch_refused_onboarding_completed' USING ERRCODE = '22023';
  END IF;

  IF v_enrolled_at IS NULL
     OR now() < v_enrolled_at + interval '24 hours' THEN
    RAISE EXCEPTION 'dispatch_refused_not_due_yet' USING ERRCODE = '22023';
  END IF;
  IF v_stage = 2 AND NOT EXISTS (
       SELECT 1 FROM private.onboarding_reminder_deliveries d1
       WHERE d1.user_id = v_uid AND d1.reminder_stage = 1
         AND d1.status = 'accepted'
         AND d1.resolved_at IS NOT NULL
         AND now() >= d1.resolved_at + interval '7 days') THEN
    RAISE EXCEPTION 'dispatch_refused_not_due_yet' USING ERRCODE = '22023';
  END IF;

  SELECT dv.enabled, dv.invalidated_at, dv.registration_version,
         dv.token, dv.environment, dv.device_timezone
  INTO v_dev_enabled, v_dev_invalidated, v_dev_version,
       v_dev_token, v_dev_env, v_dev_tz
  FROM private.onboarding_reminder_devices dv
  WHERE dv.id = v_device_id;
  IF NOT FOUND OR NOT v_dev_enabled OR v_dev_invalidated IS NOT NULL THEN
    RAISE EXCEPTION 'dispatch_refused_device_unavailable' USING ERRCODE = '22023';
  END IF;
  IF v_dev_version IS DISTINCT FROM v_claimed_version THEN
    RAISE EXCEPTION 'dispatch_refused_token_rotated' USING ERRCODE = '22023';
  END IF;
  IF v_dev_tz IS NULL
     OR EXTRACT(hour FROM (now() AT TIME ZONE v_dev_tz)) NOT BETWEEN 16 AND 19 THEN
    RAISE EXCEPTION 'dispatch_refused_quiet_hours' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY SELECT v_dev_token, v_dev_env, v_dev_tz, v_lang, v_dev_version;
END;
$function$;

-- C7. record_onboarding_reminder_result (reviewed definition)
CREATE OR REPLACE FUNCTION public.record_onboarding_reminder_result(
  p_delivery_id uuid,
  p_attempt_token uuid,
  p_status text,
  p_apns_id text,
  p_error_code text,
  p_invalidate_device boolean DEFAULT false,
  p_retryable boolean DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF p_delivery_id IS NULL OR p_attempt_token IS NULL THEN
    RAISE EXCEPTION 'invalid_arguments' USING ERRCODE = '22023';
  END IF;
  IF p_status IS NULL THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;
  IF p_status NOT IN ('accepted','failed','unknown') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;
  IF p_status = 'failed' AND p_retryable IS NULL THEN
    RAISE EXCEPTION 'invalid_arguments' USING ERRCODE = '22023';
  END IF;

  UPDATE private.onboarding_reminder_deliveries d
  SET status = p_status,
      apns_id = p_apns_id,
      error_code = p_error_code,
      resolved_at = now(),
      lease_expires_at = NULL,
      failure_kind = CASE
        WHEN p_status = 'failed' AND p_retryable THEN 'retryable'
        WHEN p_status = 'failed' THEN 'permanent'
        WHEN p_status = 'unknown' THEN 'retryable'
        ELSE NULL END,
      next_retry_at = CASE
        WHEN p_status = 'accepted' THEN NULL
        WHEN p_status = 'failed' AND NOT p_retryable THEN NULL
        ELSE now() + CASE d.attempts
          WHEN 1 THEN interval '5 minutes'
          WHEN 2 THEN interval '30 minutes'
          ELSE interval '4 hours' END
      END
  WHERE d.id = p_delivery_id
    AND d.attempt_token = p_attempt_token
    AND d.status = 'claimed';

  IF NOT FOUND THEN RETURN; END IF;

  IF p_invalidate_device THEN
    UPDATE private.onboarding_reminder_devices dv
    SET enabled = false, invalidated_at = now(), updated_at = now()
    WHERE dv.id = (SELECT d.device_id
                   FROM private.onboarding_reminder_deliveries d
                   WHERE d.id = p_delivery_id)
      AND dv.registration_version =
            (SELECT d.device_registration_version
             FROM private.onboarding_reminder_deliveries d
             WHERE d.id = p_delivery_id);
  END IF;
END;
$function$;

-- C8. set_onboarding_reminder_rollout_mode (reviewed definition)
CREATE OR REPLACE FUNCTION public.set_onboarding_reminder_rollout_mode(
  p_mode text
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF p_mode IS NULL OR p_mode NOT IN ('disabled','test_only','production') THEN
    RAISE EXCEPTION 'invalid_mode' USING ERRCODE = '22023';
  END IF;
  UPDATE private.onboarding_reminder_rollout
  SET mode = p_mode, updated_at = now()
  WHERE id = 1;
END;
$function$;

-- C9. set_onboarding_reminder_test_account (reviewed definition)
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

-- C10. prepare_onboarding_reminder_test (reviewed signature:
--      p_enrolled_at timestamptz; requires allowlisted enrolled account)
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
-- Section D: Privileges (reviewed block, re-issued)
-- ============================================================

REVOKE ALL ON TABLE private.onboarding_reminder_rollout FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE private.onboarding_reminder_state FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE private.onboarding_reminder_devices FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE private.onboarding_reminder_deliveries FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE private.onboarding_reminder_test_accounts FROM PUBLIC, anon, authenticated, service_role;

-- Client RPCs: self-service, authenticated only.
REVOKE EXECUTE ON FUNCTION public.enroll_onboarding_reminder(uuid,text,text,integer,text,text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.withdraw_onboarding_reminder() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_onboarding_reminder_status() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.deregister_onboarding_reminder_device(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enroll_onboarding_reminder(uuid,text,text,integer,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.withdraw_onboarding_reminder() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_onboarding_reminder_status() TO authenticated;
GRANT EXECUTE ON FUNCTION public.deregister_onboarding_reminder_device(uuid) TO authenticated;

-- Service RPCs: edge function only.
REVOKE EXECUTE ON FUNCTION public.claim_onboarding_reminder_batch(integer,integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.authorize_onboarding_reminder_dispatch(uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.record_onboarding_reminder_result(uuid,uuid,text,text,text,boolean,boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_onboarding_reminder_rollout_mode(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.set_onboarding_reminder_test_account(uuid,boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.prepare_onboarding_reminder_test(uuid,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_onboarding_reminder_batch(integer,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.authorize_onboarding_reminder_dispatch(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_onboarding_reminder_result(uuid,uuid,text,text,text,boolean,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_onboarding_reminder_rollout_mode(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.set_onboarding_reminder_test_account(uuid,boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.prepare_onboarding_reminder_test(uuid,timestamptz) TO service_role;
