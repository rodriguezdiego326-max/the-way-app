-- # Owner Dashboard: Read-Only Apple Sandbox Transactions Listing (owner_list_sandbox_transactions)
--
-- 1. Purpose
--    New owner-dashboard data endpoint listing Apple sandbox transaction
--    records from private.apple_sandbox_transactions with owner + aal2 MFA
--    enforcement, clamped pagination, deterministic ordering, and a filtered
--    total_count for paging. Does NOT modify the write RPC
--    public.record_apple_sandbox_transaction, the table, its constraints,
--    or any table permission.
--
-- 2. New Function
--    public.owner_list_sandbox_transactions(p_limit integer DEFAULT 25,
--      p_offset integer DEFAULT 0)
--    Returns TABLE(record_id uuid, product_id text, state text,
--      environment text, expires_at timestamptz, signed_date timestamptz,
--      verified_at timestamptz, total_count bigint).
--    - First executable statement: PERFORM public.owner_portal_access();
--      enforces active APP_OWNER and aal = 'aal2' (raises 'owner_required' /
--      'mfa_required', SQLSTATE 42501).
--    - STABLE, SECURITY DEFINER, SET search_path TO '', fully qualified refs.
--    - Returns ONLY: record ID, product ID, recorded state, environment,
--      expires_at, signed_date, verified_at, total_count. Deliberately
--      EXCLUDES user IDs, app account tokens, Apple transaction IDs,
--      original transaction IDs, payload hashes, bundle IDs, and signed
--      payloads.
--    - Sandbox records only: WHERE environment = 'Sandbox' (redundant with
--      the table's environment whitelist but enforced explicitly here).
--    - Page size clamped 1..100 (default 25); offset >= 0.
--    - Ordering: verified_at DESC, record ID ASC (deterministic).
--    - total_count is COUNT(*) OVER the full filtered set, computed before
--      LIMIT/OFFSET.
--
-- 3. Semantics (IMPORTANT)
--    - `state` is the recorded state captured at verification time. It is a
--      HISTORICAL SNAPSHOT. It is NOT the subscriber's current entitlement
--      and NOT proof of a currently paid subscription. A row with state
--      'active_sample'/'expired' reflects what the record said when it was
--      stored (allowed values per apple_sandbox_transactions_state_check:
--      active_sample, expired, revoked, superseded).
--    - An EMPTY page (offset past the end) returns ZERO rows: there is no
--      total_count-only row. Clients must handle an empty result set and
--      cannot read total_count from it.
--
-- 4. Security
--    - REVOKE EXECUTE FROM PUBLIC and anon; GRANT EXECUTE TO authenticated
--      (Postgres grants EXECUTE to PUBLIC on new functions by default, so
--      the explicit REVOKE is mandatory). Owner + aal2 is enforced inside
--      every call via owner_portal_access().
--    - private.apple_sandbox_transactions has no grants for client roles and
--      RLS enabled with zero policies; it is reachable here only because
--      this function is SECURITY DEFINER.
--
-- 5. Important Notes
--    - New function name only; record_apple_sandbox_transaction(),
--      owner_list_complimentary_access(), owner_list_users(), and all table
--      permissions are unchanged.
--    - No user records, emails, keys, tokens, or transaction payloads are
--      embedded in this file.

CREATE OR REPLACE FUNCTION public.owner_list_sandbox_transactions(
  p_limit integer DEFAULT 25,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  record_id uuid,
  product_id text,
  state text,
  environment text,
  expires_at timestamptz,
  signed_date timestamptz,
  verified_at timestamptz,
  total_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_limit integer;
  v_offset integer;
BEGIN
  -- Gate FIRST: owner + aal2. Nothing else executes until this passes.
  PERFORM public.owner_portal_access();

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 25), 1), 100);
  v_offset := GREATEST(COALESCE(p_offset, 0), 0);

  RETURN QUERY
  SELECT
    (t.id)::uuid AS record_id,
    (t.product_id)::text AS product_id,
    (t.state)::text AS state,
    (t.environment)::text AS environment,
    (t.expires_at)::timestamptz AS expires_at,
    (t.signed_date)::timestamptz AS signed_date,
    (t.verified_at)::timestamptz AS verified_at,
    (COUNT(*) OVER ())::bigint AS total_count
  FROM private.apple_sandbox_transactions t
  WHERE t.environment = 'Sandbox'
  ORDER BY t.verified_at DESC, t.id ASC
  LIMIT v_limit OFFSET v_offset;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.owner_list_sandbox_transactions(integer, integer)
  FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.owner_list_sandbox_transactions(integer, integer)
  TO authenticated;
