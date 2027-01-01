-- # Owner Dashboard: Read-Only User Details (owner_get_user_details)
--
-- 1. Purpose
--    New owner-dashboard endpoint returning AT MOST ONE account record,
--    selected by auth.users.id, for a User Details view in the website
--    owner dashboard. Returns zero rows when the account does not exist.
--    Does NOT modify owner_portal_access(), owner_list_users(),
--    owner_list_complimentary_access(), owner_list_sandbox_transactions(),
--    owner_dashboard_overview(), the write RPC, any table, or any table
--    permission.
--
-- 2. New Function
--    public.owner_get_user_details(p_user_id uuid)
--    Returns TABLE(user_id uuid, display_name text, email text,
--      account_created_at timestamptz, app_language text,
--      onboarding_completed boolean, complimentary_scopes text[]).
--    - First executable statement: PERFORM public.owner_portal_access();
--      enforces active APP_OWNER and aal = 'aal2' (raises 'owner_required' /
--      'mfa_required', SQLSTATE 42501).
--    - Rejects a NULL p_user_id (raises 'user_id_required', SQLSTATE 22004
--      null_value_not_allowed) AFTER the gate, so a non-owner's denial
--      reason stays owner_required/mfa_required.
--    - SECURITY DEFINER, STABLE, SET search_path TO '', fully qualified refs.
--    - Single row selected by auth.users.id = p_user_id via LEFT JOIN to
--      public.profiles, so accounts WITHOUT a profile row still return:
--      display_name and app_language remain NULL, while only
--      onboarding_completed is coalesced to false.
--    - complimentary_scopes: ACTIVE personal grant scopes matching
--      profile_id = the account, church_id IS NULL, active = true,
--      scope restricted to the known whitelist
--      ('subscription', 'translation', 'full'), DEDUPLICATED and sorted.
--    - An empty scopes array means no active personal grants — it does NOT
--      mean the account has no paid subscription (no paid-subscription
--      status is inferred from complimentary access).
--    - Returns NO prayers, conversations, family details, notes, passwords,
--      tokens, or other authentication secrets.
--
-- 3. Security
--    - REVOKE EXECUTE FROM PUBLIC and anon; GRANT EXECUTE TO authenticated
--      (Postgres grants EXECUTE to PUBLIC on new functions by default, so
--      the explicit REVOKE is mandatory). Owner + aal2 is enforced inside
--      every call via owner_portal_access().
--    - auth.users, public.profiles, and private.complimentary_access are
--      reachable here only because the function is SECURITY DEFINER.
--
-- 4. Important Notes
--    - New function name only; all existing functions, permissions, and
--      table data are unchanged.
--    - No user records, emails, keys, tokens, or payloads are embedded in
--      this file.

CREATE OR REPLACE FUNCTION public.owner_get_user_details(p_user_id uuid)
RETURNS TABLE (
  user_id uuid,
  display_name text,
  email text,
  account_created_at timestamptz,
  app_language text,
  onboarding_completed boolean,
  complimentary_scopes text[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  -- Gate FIRST: owner + aal2. Nothing else executes until this passes.
  PERFORM public.owner_portal_access();

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'user_id_required'
      USING ERRCODE = '22004';
  END IF;

  RETURN QUERY
  SELECT
    (u.id)::uuid AS user_id,
    (p.display_name)::text AS display_name,
    (u.email)::text AS email,
    (u.created_at)::timestamptz AS account_created_at,
    (p.app_language)::text AS app_language,
    COALESCE(p.onboarding_completed, false) AS onboarding_completed,
    ARRAY(
      SELECT DISTINCT (g.scope)::text
      FROM private.complimentary_access g
      WHERE g.profile_id = p_user_id
        AND g.church_id IS NULL
        AND g.active = true
        AND g.scope IN ('subscription', 'translation', 'full')
      ORDER BY 1
    ) AS complimentary_scopes
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id
  WHERE u.id = p_user_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.owner_get_user_details(uuid)
  FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.owner_get_user_details(uuid)
  TO authenticated;
