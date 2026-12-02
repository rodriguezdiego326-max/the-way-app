-- ============================================================
-- Onboarding reminder enrollment — PROPOSED, NOT YET APPLIED (v5)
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
-- 2. New tables (private schema, RLS enabled, NO policies; ALL direct table
--    privileges are explicitly revoked from PUBLIC, anon, authenticated AND
--    service_role — access happens ONLY through the SECURITY DEFINER
--    functions below, which run as the table owner)
--    - onboarding_reminder_rollout: SINGLE-ROW rollout mode switch —
--      'disabled' (default) | 'test_only' | 'production'. THIS, not the
--      absence of a cron job, is the server-side sending safeguard: claim
--      and dispatch authorization both refuse while disabled, and
--      test_only restricts every claim and every dispatch to allowlisted
--      test accounts only. Every rollout predicate FAILS CLOSED: permission
--      is exactly mode = 'production' OR (mode = 'test_only' AND the
--      account is allowlisted); a missing or disabled mode matches neither
--      branch and grants nothing.
--    - onboarding_reminder_state: one row per account. status:
--      'none' | 'enrolled' | 'withdrawn' | 'completed' (terminal).
--    - onboarding_reminder_devices: device tokens keyed by auth.users.id,
--      ON DELETE CASCADE. registration_version increments on every
--      registration so results can be bound to the token version that was
--      claimed. Cross-account installation reuse is invalidated at
--      enrollment under a per-installation advisory lock (concurrent
--      registrations of the same installation serialize; the UNIQUE key is
--      the backstop — UPDATE-then-INSERT alone is NOT relied upon).
--    - onboarding_reminder_deliveries: claim ledger, UNIQUE (user_id,
--      reminder_stage). status: 'pending' | 'claimed' | 'accepted' |
--      'failed' | 'unknown'. attempts capped at 3 per stage. Retryable
--      failures carry failure_kind='retryable' + next_retry_at backoff
--      (5 min, 30 min, 4 h); permanent failures are never auto-retried.
--      resolved_at is recorded for accepted, failed AND unknown outcomes.
--    - onboarding_reminder_test_accounts: allowlist for controlled device
--      tests (see prepare_onboarding_reminder_test).
--
-- 3. Client-reachable RPCs (public schema, authenticated only, owner resolved
--    from auth.uid(); never from a parameter). "Authenticated owner functions"
--    means SELF-SERVICE: every signed-in user manages only their OWN reminder
--    settings (consent, device, status, withdrawal). This is NOT an
--    APP_OWNER-only restriction — private.is_app_owner() and the owner-portal
--    MFA gate are deliberately NOT used here.
--    - enroll_onboarding_reminder: FIRST checks whether onboarding is already
--      complete (returns 'completed', writes nothing) — it does not wait for
--      the next claim batch to stop. Validates token/environment/build/
--      timezone server-side (timezone NULL when unknown/invalid). Active
--      consent keeps its original enrolled_at (no clock reset); re-enrollment
--      after withdrawal restarts the 24h clock but preserves attempt history
--      and accepted stages (deliveries are never reset); 'completed' is
--      terminal. Device registration runs under a per-installation advisory
--      lock: the cross-account invalidation and the upsert serialize, and the
--      UNIQUE (user_id, installation_id, environment) key backstops any
--      residual race.
--    - withdraw_onboarding_reminder: account-wide; disables all devices.
--    - get_onboarding_reminder_status: minimal own-account status, no tokens.
--    - deregister_onboarding_reminder_device: called by the app while still
--      authenticated, before sign-out / account switch. Best-effort: if it
--      fails (offline, revoked session), the old account's device row stays
--      enabled until the next enrollment on the same installation invalidates
--      it or APNs reports the token unregistered. Absolute cross-account
--      protection is NOT claimed.
--
-- 4. Service-role-only RPCs for the edge function (EXECUTE revoked from
--    PUBLIC, anon AND authenticated)
--    - claim_onboarding_reminder_batch: rollout-mode gate; terminal
--      completion transition; expired-lease recovery (expired in-flight
--      claims are recorded as 'unknown' = potentially sent, with a retry
--      backoff; they still count against the 3-attempt cap); lazy stage-row
--      creation; TIMING RECHECKED FOR EVERY CANDIDATE ROW INCLUDING existing
--      pending/failed/unknown rows (BOTH stages require at least 24h since
--      the CURRENT enrolled_at; stage 2 additionally requires stage 1 still
--      'accepted' AND at least 7 days since its resolution); accounts
--      WITHOUT an eligible device are filtered out BEFORE the batch limit;
--      deterministic oldest-first ordering (created_at, user_id,
--      reminder_stage); atomic claim whose UPDATE re-checks the DELIVERY
--      row itself (status, retry window, attempts) against the fresh row
--      version at lock time, so a delivery changed by another worker — e.g.
--      a newly imposed backoff or a permanent failure — is skipped rather
--      than claimed through a stale snapshot. The re-joined state/device
--      predicates and the rollout mode run on the statement's snapshot;
--      concurrent changes there are NOT guaranteed visible to this UPDATE
--      and are caught instead by the MANDATORY pre-dispatch authorization
--      (authorize_onboarding_reminder_dispatch) immediately before each
--      send, subject to the separately documented authorization-to-APNs
--      race; attempts increment and a fresh
--      attempt_token lease is bound to the device's registration_version.
--    - authorize_onboarding_reminder_dispatch: called IMMEDIATELY BEFORE each
--      APNs request. Re-validates the lease token and expiry, rollout mode,
--      test allowlist, consent, onboarding completion, timing, device
--      availability AND registration_version (a result/decision bound to an
--      old token version can never authorize or invalidate a rotated token),
--      and quiet hours. Returns the CURRENT token + version to dispatch.
--    - record_onboarding_reminder_result: guarded by attempt_token and
--      status='claimed' (a stale worker can never overwrite a newer attempt;
--      accepted rows are final). Distinguishes retryable from permanent
--      failures; permanent failures get no next_retry_at (never auto-
--      retried). Rejects a NULL status explicitly. resolved_at recorded for
--      accepted, failed AND unknown.
--    - set_onboarding_reminder_rollout_mode: switch the server-side mode.
--    - set_onboarding_reminder_test_account / prepare_onboarding_reminder_test:
--      controlled testing only; production timing rules are never changed
--      globally.
--
-- 5. Deliberately NOT in this migration
--    - No cron job, no Vault secret, no APNs scheduling. NOTE: the absence
--      of the cron job is NOT the sending safeguard — the rollout mode is.
--      Scheduling is added later only after device tests pass; the mode
--      stays 'disabled' until then even if a scheduler existed.
--    - No changes to push_preferences, push_devices, profiles, or any
--      existing owner-portal function.
--
-- 6. Timing rules
--    - First reminder >= 24h after the CURRENT enrolled_at (rechecked at
--      claim time, so withdrawal/re-enrollment re-arms the clock even for
--      already-created rows). Stage 2 >= 7 days after the first ACCEPTED
--      stage-1 resolution (also rechecked at claim time). APNs 200 is
--      'accepted', never "delivered". Ambiguous outcomes ('unknown') can
--      still produce a duplicate delivery. GUARANTEE: at most one RECORDED
--      accepted result per stage — actual duplicate delivery remains
--      possible after an ambiguous outcome; collapse IDs are set but not
--      relied upon.

CREATE TABLE IF NOT EXISTS private.onboarding_reminder_rollout (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  mode text NOT NULL DEFAULT 'disabled'
    CHECK (mode IN ('disabled','test_only','production')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO private.onboarding_reminder_rollout (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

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
  registration_version integer NOT NULL DEFAULT 1,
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
  failure_kind text CHECK (failure_kind IN ('retryable','permanent')),
  next_retry_at timestamptz,
  device_id uuid REFERENCES private.onboarding_reminder_devices(id) ON DELETE SET NULL,
  device_registration_version integer,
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

ALTER TABLE private.onboarding_reminder_rollout ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.onboarding_reminder_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.onboarding_reminder_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.onboarding_reminder_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.onboarding_reminder_test_accounts ENABLE ROW LEVEL SECURITY;
-- No policies. Direct client access is denied; only the SECURITY DEFINER
-- functions below touch these tables (they run as the table owner).

-- ============================================================
-- Client-reachable RPCs (owner resolved from auth.uid(); self-service)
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

  -- Serialize every registration decision for this installation. The
  -- advisory lock makes the cross-account invalidation + upsert sequence
  -- atomic against a concurrent registration of the SAME installation by a
  -- DIFFERENT account (e.g. account switching); the UNIQUE key below is the
  -- backstop that makes the upsert itself idempotent.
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
        -- Every registration event bumps the version; results and dispatch
        -- authorization bind to it, so a result for an old token can never
        -- invalidate a newly rotated one.
        registration_version = private.onboarding_reminder_devices.registration_version + 1,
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
-- switch on the same installation. Best-effort: if the call fails (offline,
-- revoked session) the old account's row stays enabled until the next
-- enrollment on the same installation invalidates it or APNs reports the
-- token unregistered.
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
DECLARE
  v_mode text;
BEGIN
  SELECT mode INTO v_mode FROM private.onboarding_reminder_rollout WHERE id = 1;

  IF v_mode IS NULL OR v_mode = 'disabled' THEN
    -- Still recover expired leases for bookkeeping; no new claims, no sends.
    -- The mode — not the absence of a cron job — is the sending safeguard.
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

  -- Recover expired leases. An expired in-flight claim is potentially sent,
  -- so the attempt is recorded as 'unknown' (retryable, after backoff), not
  -- retried silently; it still counts against the 3-attempt cap.
  UPDATE private.onboarding_reminder_deliveries d
  SET status = 'unknown',
      resolved_at = now(),
      failure_kind = 'retryable',
      next_retry_at = now() + CASE d.attempts
        WHEN 1 THEN interval '5 minutes'
        WHEN 2 THEN interval '30 minutes'
        ELSE interval '4 hours' END
  WHERE d.status = 'claimed' AND d.lease_expires_at < now();

  -- Lazy stage-row creation: stage 1 at 24h after enrollment, stage 2 at
  -- 7 days after the first ACCEPTED stage-1 send. (Creation is cheap; the
  -- authoritative timing gate is rechecked per row at claim time below.)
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

  -- Claim. candidates picks the device per row FIRST and filters rows
  -- without an eligible device BEFORE the batch limit, so a device-less
  -- account can never occupy a slot. Ordering is fully deterministic
  -- (created_at, user_id, reminder_stage) and each claim consumes one of at
  -- most 3 attempts, so a repeatedly failing row cannot starve others.
  -- Concurrency layering: (a) the delivery-row UPDATE guards (status,
  -- retry window, attempts) re-check the delivery row's own fresh version
  -- at lock time; (b) the state/device/mode predicates below evaluate on
  -- the statement's snapshot — a concurrent change to those tables is NOT
  -- guaranteed visible here and is NOT this UPDATE's job to catch; (c) the
  -- separate pre-dispatch authorization remains MANDATORY and re-reads
  -- everything immediately before each send. A concurrent change may
  -- therefore make a claim obsolete; authorization refuses it before
  -- sending (subject to the separately documented authorization-to-APNs
  -- race). No claim-level recheck should be relied on for consent,
  -- completion, mode, or device state.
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
        -- Quiet hours: 16:00-20:00 local. NULL/invalid timezone defers.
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
      -- test_only restricts recipients to explicitly allowlisted accounts.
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
      -- Timing recheck for EVERY candidate, including existing
      -- pending/failed/unknown rows, against the CURRENT enrolled_at:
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
      -- Delivery-row update guards (fresh row version at lock time): if
      -- another worker recorded a result, imposed a backoff, or consumed
      -- the last attempt between the candidate scan and this UPDATE, the
      -- status/retry-window/attempts predicates below no longer match and
      -- the row is skipped instead of claimed through a stale snapshot.
      -- Rollout permission, expressed fail-closed: exactly one of these
      -- grants. A missing or disabled mode satisfies neither branch.
      AND ((SELECT r.mode FROM private.onboarding_reminder_rollout r
            WHERE r.id = 1) = 'production'
           OR ((SELECT r2.mode FROM private.onboarding_reminder_rollout r2
                WHERE r2.id = 1) = 'test_only'
               AND EXISTS (SELECT 1 FROM private.onboarding_reminder_test_accounts t
                           WHERE t.user_id = d.user_id)))
      -- Snapshot-based re-checks (state, device, mode): see the layering
      -- comment above — these are NOT a concurrency guarantee; the
      -- pre-dispatch authorization is the mandatory later check.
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
      -- Delivery-row update guards: re-checked against the delivery row's
      -- own fresh version at lock time.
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

-- Called IMMEDIATELY BEFORE each APNs request. Re-validates everything the
-- claim assumed, returns the CURRENT device token and its registration
-- version. Any refusal raises 'dispatch_refused_<reason>'; the caller maps
-- the reason to a recorded result (see spec section 5) and never dispatches.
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

  -- Timing recheck against the CURRENT clock and CURRENT enrolled_at. The
  -- fresh 24-hour waiting period after (re-)enrollment applies to BOTH
  -- stages; stage 2 additionally requires stage 1 accepted >= 7 days.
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
  -- Token-version binding: if the device re-registered since the claim, the
  -- claimed attempt must NOT dispatch or invalidate the rotated token.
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
  -- Reject a NULL status explicitly: `NULL NOT IN (...)` would silently
  -- evaluate to NULL and skip the check.
  IF p_status IS NULL THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;
  IF p_status NOT IN ('accepted','failed','unknown') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;
  IF p_status = 'failed' AND p_retryable IS NULL THEN
    RAISE EXCEPTION 'invalid_arguments' USING ERRCODE = '22023';
  END IF;

  -- Lease-token guard: a stale worker's token no longer matches once a newer
  -- attempt has claimed the row, so it cannot overwrite a newer result.
  -- Rows already 'accepted' are final and can never be overwritten.
  -- resolved_at is recorded for accepted, failed AND unknown outcomes.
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
    -- Version guard: only the registration the claim was bound to can be
    -- invalidated. If the token rotated after the claim, this update's
    -- version predicate no longer matches and the NEW registration survives.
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

-- ============================================================
-- Rollout mode switch (service-role only)
-- ============================================================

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

-- Direct table access is denied to every role, including service_role:
-- all reads and writes go through the SECURITY DEFINER functions above
-- (which run as the table owner). Explicitly revoked, not assumed.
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
