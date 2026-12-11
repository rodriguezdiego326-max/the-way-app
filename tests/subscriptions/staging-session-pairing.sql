-- READ-ONLY TEMPLATE; statically reviewed, not hosted execution evidence.
-- Execute ONLY with an independently verified target of ovtkhdsvbkvqjbkujrqw.
-- A database name cannot identify the Supabase project. Never target production.
-- Fill the five placeholders privately from this run's account mapping and
-- readiness.json, preserving timestamp precision. Do not enter UUIDs or tokens.
-- Run only AFTER both prepare-ban positive controls and BEFORE banning A.
-- No concurrent sign-in/refresh/session creation or other fixture changes.
-- Stop on the FIRST error (psql -X -v ON_ERROR_STOP=1, or an equivalent batch).
-- A failure requires ROLLBACK and blocks qualification; no unconditional PASS.
-- Publish only the final result row, never this privately filled template.

BEGIN READ ONLY;
SET LOCAL statement_timeout = '20s';
SET LOCAL lock_timeout = '3s';
SET LOCAL TIME ZONE 'UTC';
-- Fail rather than mistake an RLS-filtered inventory for a complete inventory.
SET LOCAL row_security = off;

DO $guard$
DECLARE
  email_a constant text := 'REPLACE_WITH_EXACT_A_SYNTHETIC_EMAIL';
  email_b constant text := 'REPLACE_WITH_EXACT_B_SYNTHETIC_EMAIL';
  started_text constant text := 'REPLACE_WITH_READINESS_PREPARATION_STARTED_AT_UTC';
  prepared_text constant text := 'REPLACE_WITH_READINESS_PREPARED_AT_UTC';
  deadline_text constant text := 'REPLACE_WITH_READINESS_DEADLINE_UTC';
  utc_pattern constant text := '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$';
  started_at timestamptz;
  prepared_at timestamptz;
  deadline_at timestamptz;
  checked_at timestamptz;
  account_a uuid;
  account_b uuid;
  session_a uuid;
  session_b uuid;
  user_count bigint;
  session_count bigint;
BEGIN
  IF position('REPLACE_WITH_' IN email_a || email_b || started_text || prepared_text || deadline_text) > 0
    OR email_a !~ '^solapath-qualification-[a-z0-9-]{8,80}@example[.]invalid$'
    OR email_b !~ '^solapath-qualification-[a-z0-9-]{8,80}@example[.]invalid$'
    OR email_a = email_b
    OR started_text !~ utc_pattern OR prepared_text !~ utc_pattern OR deadline_text !~ utc_pattern
  THEN RAISE EXCEPTION 'exact_fixture_and_readiness_inputs_required'; END IF;

  BEGIN
    started_at := started_text::timestamptz;
    prepared_at := prepared_text::timestamptz;
    deadline_at := deadline_text::timestamptz;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'invalid_readiness_timestamp';
  END;
  checked_at := clock_timestamp();
  IF started_at > prepared_at OR prepared_at > checked_at
    OR prepared_at >= deadline_at OR deadline_at > prepared_at + interval '10 minutes'
    OR checked_at >= deadline_at
  THEN RAISE EXCEPTION 'current_fixed_operator_window_required'; END IF;

  SELECT count(*) INTO user_count FROM auth.users;
  SELECT count(*) INTO session_count FROM auth.sessions;
  IF user_count <> 2 OR session_count <> 2
    OR (SELECT count(*) FROM auth.users WHERE email IN (email_a,email_b)) <> 2
  THEN RAISE EXCEPTION 'exact_two_user_two_session_inventory_required'; END IF;
  IF EXISTS (
    SELECT 1 FROM auth.users
    WHERE email IN (email_a,email_b) AND (
      email_confirmed_at IS NULL OR deleted_at IS NOT NULL
      OR banned_until > checked_at OR role IS DISTINCT FROM 'authenticated'
      OR is_super_admin IS TRUE OR is_anonymous IS TRUE
    )
  ) THEN RAISE EXCEPTION 'confirmed_active_ordinary_accounts_required'; END IF;

  -- Baseline's untrusted user_metadata owner/Family claims are intentional.
  -- Check the actual registries, not those claims. Read no password/token data.
  IF EXISTS (SELECT 1 FROM auth.mfa_factors)
    OR EXISTS (SELECT 1 FROM private.app_admins)
    OR EXISTS (SELECT 1 FROM public.profiles)
    OR EXISTS (SELECT 1 FROM public.family_profiles)
    OR EXISTS (SELECT 1 FROM public.family_account_memberships)
    OR EXISTS (SELECT 1 FROM public.family_members)
    OR EXISTS (SELECT 1 FROM public.family_invitations)
    OR EXISTS (SELECT 1 FROM billing_candidate.family_seats)
    OR EXISTS (SELECT 1 FROM billing_candidate.family_adult_eligibility)
    OR EXISTS (SELECT 1 FROM billing_candidate.adult_review_requests)
  THEN RAISE EXCEPTION 'ordinary_unenrolled_isolated_fixtures_required'; END IF;
  IF (SELECT count(*) FROM billing_candidate.purchase_binding_config WHERE singleton AND NOT enabled) <> 1
    OR (SELECT count(*) FROM billing_candidate.feature_enforcement_config WHERE singleton AND NOT enabled) <> 1
    OR (SELECT count(*) FROM billing_candidate.grace_config WHERE singleton AND NOT enabled) <> 1
    OR NOT has_function_privilege('service_role','public.billing_check_active_session(uuid,uuid)','EXECUTE')
    OR has_function_privilege('anon','public.billing_check_active_session(uuid,uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public.billing_check_active_session(uuid,uuid)','EXECUTE')
  THEN RAISE EXCEPTION 'locked_controls_and_trusted_bridge_required'; END IF;

  SELECT id INTO STRICT account_a FROM auth.users WHERE email = email_a;
  SELECT id INTO STRICT account_b FROM auth.users WHERE email = email_b;
  IF account_a = account_b
    OR (SELECT count(*) FROM auth.sessions WHERE user_id = account_a) <> 1
    OR (SELECT count(*) FROM auth.sessions WHERE user_id = account_b) <> 1
    OR EXISTS (
      SELECT 1 FROM auth.sessions
      WHERE created_at IS NULL OR created_at < started_at OR created_at > prepared_at
        OR (not_after IS NOT NULL AND not_after <= clock_timestamp())
    )
  THEN RAISE EXCEPTION 'one_fresh_active_session_per_exact_account_required'; END IF;
  SELECT id INTO STRICT session_a FROM auth.sessions WHERE user_id = account_a;
  SELECT id INTO STRICT session_b FROM auth.sessions WHERE user_id = account_b;
  IF session_a = session_b THEN RAISE EXCEPTION 'distinct_genuine_sessions_required'; END IF;

  -- Transaction-local settings only; no IDs are returned and ROLLBACK clears them.
  PERFORM set_config('solapath_pairing.account_a',account_a::text,true);
  PERFORM set_config('solapath_pairing.account_b',account_b::text,true);
  PERFORM set_config('solapath_pairing.session_a',session_a::text,true);
  PERFORM set_config('solapath_pairing.session_b',session_b::text,true);
  PERFORM set_config('solapath_pairing.user_count',user_count::text,true);
  PERFORM set_config('solapath_pairing.session_count',session_count::text,true);
  PERFORM set_config('solapath_pairing.deadline',deadline_at::text,true);
END;
$guard$;

SET LOCAL ROLE service_role;
DO $pairs$
DECLARE
  account_a uuid := current_setting('solapath_pairing.account_a')::uuid;
  account_b uuid := current_setting('solapath_pairing.account_b')::uuid;
  session_a uuid := current_setting('solapath_pairing.session_a')::uuid;
  session_b uuid := current_setting('solapath_pairing.session_b')::uuid;
  deadline_at timestamptz := current_setting('solapath_pairing.deadline')::timestamptz;
  aa boolean;
  bb boolean;
  ab boolean;
  ba boolean;
  checked_at timestamptz;
BEGIN
  IF clock_timestamp() >= deadline_at THEN RAISE EXCEPTION 'operator_window_expired'; END IF;
  IF public.billing_release_enabled() IS DISTINCT FROM false
  THEN RAISE EXCEPTION 'billing_release_must_remain_disabled'; END IF;
  SELECT public.billing_check_active_session(account_a,session_a),
    public.billing_check_active_session(account_b,session_b),
    public.billing_check_active_session(account_a,session_b),
    public.billing_check_active_session(account_b,session_a)
  INTO aa,bb,ab,ba;
  checked_at := clock_timestamp();
  IF checked_at >= deadline_at THEN RAISE EXCEPTION 'operator_window_expired'; END IF;
  IF aa IS DISTINCT FROM true OR bb IS DISTINCT FROM true
    OR ab IS DISTINCT FROM false OR ba IS DISTINCT FROM false
  THEN RAISE EXCEPTION 'genuine_correct_and_crossed_pairs_failed'; END IF;
  PERFORM set_config('solapath_pairing.aa',aa::text,true);
  PERFORM set_config('solapath_pairing.bb',bb::text,true);
  PERFORM set_config('solapath_pairing.ab',ab::text,true);
  PERFORM set_config('solapath_pairing.ba',ba::text,true);
  PERFORM set_config('solapath_pairing.checked_at',checked_at::text,true);
END;
$pairs$;

-- The only result row: four booleans, two counts and the actual check timestamp.
SELECT current_setting('solapath_pairing.aa')::boolean AS account_a_session_a,
  current_setting('solapath_pairing.bb')::boolean AS account_b_session_b,
  current_setting('solapath_pairing.ab')::boolean AS account_a_session_b,
  current_setting('solapath_pairing.ba')::boolean AS account_b_session_a,
  current_setting('solapath_pairing.user_count')::bigint AS auth_user_count,
  current_setting('solapath_pairing.session_count')::bigint AS auth_session_count,
  current_setting('solapath_pairing.checked_at')::timestamptz AS checked_at_utc;
ROLLBACK;
