-- # Owner Dashboard: Read-Only Overview (owner_dashboard_overview)
--
-- 1. Purpose
--    New owner-dashboard Overview endpoint returning exactly one row of
--    aggregate counts with owner + aal2 MFA enforcement. Counting each
--    source independently (no joins), so totals cannot be multiplied.
--    Does NOT modify owner_portal_access(), owner_list_users(),
--    owner_list_complimentary_access(), owner_list_sandbox_transactions(),
--    the write RPC, any table, or any table permission.
--
-- 2. New Function
--    public.owner_dashboard_overview()
--    No arguments. Returns TABLE(total_users bigint,
--      active_personal_grants bigint, active_church_grants bigint,
--      sandbox_snapshot_count bigint).
--    - First executable statement: PERFORM public.owner_portal_access();
--      enforces active APP_OWNER and aal = 'aal2' (raises 'owner_required' /
--      'mfa_required', SQLSTATE 42501).
--    - SECURITY DEFINER, STABLE, SET search_path TO '', fully qualified refs.
--    - Always returns exactly ONE row, including when every count is zero.
--    - total_users: count of rows in auth.users — matches the Users
--      directory (owner_list_users has no filters other than pagination, so
--      the unfiltered user count is the directory total).
--    - active_personal_grants: count of ACTIVE complimentary grant records
--      with profile_id set and church_id null.
--    - active_church_grants: count of ACTIVE complimentary grant records
--      with church_id set and profile_id null.
--      (complimentary_access_check guarantees exactly one of the two is set,
--      so the two counts never overlap; both mean grant RECORDS, not unique
--      recipients.)
--    - sandbox_snapshot_count: count of private.apple_sandbox_transactions
--      rows where environment = 'Sandbox'. This counts STORED SNAPSHOTS,
--      not unique purchases, customers, or revenue.
--    - Returns NO identifying information, tokens, hashes, notes, or
--      payloads — only the four aggregate counts.
--    - Does NOT calculate paid subscriptions, revenue, or payouts; those
--      sources are not connected.
--
-- 3. Security
--    - REVOKE EXECUTE FROM PUBLIC and anon; GRANT EXECUTE TO authenticated
--      (Postgres grants EXECUTE to PUBLIC on new functions by default, so
--      the explicit REVOKE is mandatory). Owner + aal2 is enforced inside
--      every call via owner_portal_access().
--    - auth.users, private.complimentary_access, and
--      private.apple_sandbox_transactions are reachable here only because
--      the function is SECURITY DEFINER.
--
-- 4. Important Notes
--    - New function name only; all existing functions, permissions, and
--      table data are unchanged.
--    - No user records, emails, keys, tokens, or payloads are embedded in
--      this file.

CREATE OR REPLACE FUNCTION public.owner_dashboard_overview()
RETURNS TABLE (
  total_users bigint,
  active_personal_grants bigint,
  active_church_grants bigint,
  sandbox_snapshot_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  -- Gate FIRST: owner + aal2. Nothing else executes until this passes.
  PERFORM public.owner_portal_access();

  RETURN QUERY
  SELECT
    (SELECT COUNT(*) FROM auth.users)::bigint,
    (SELECT COUNT(*) FROM private.complimentary_access
      WHERE active = true AND profile_id IS NOT NULL AND church_id IS NULL)::bigint,
    (SELECT COUNT(*) FROM private.complimentary_access
      WHERE active = true AND church_id IS NOT NULL AND profile_id IS NULL)::bigint,
    (SELECT COUNT(*) FROM private.apple_sandbox_transactions
      WHERE environment = 'Sandbox')::bigint;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.owner_dashboard_overview()
  FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.owner_dashboard_overview()
  TO authenticated;
