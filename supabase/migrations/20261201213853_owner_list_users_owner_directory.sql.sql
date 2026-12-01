/*
# Owner user directory (read-only) for the website owner dashboard

1. Purpose
   - Adds one read-only database function, `public.owner_list_users`, that the
     future website owner dashboard will call to list app users.
   - No tables are created or altered. No existing mobile app function,
     permission, or Bible library is touched.

2. New Functions
   - `public.owner_list_users(p_search text, p_limit integer, p_offset integer)`
     - Returns one row per sign-in account with: user ID, display name, email,
       account creation date (from auth.users.created_at), app language,
       onboarding completion, and the account's ACTIVE PERSONAL
       complimentary-access scopes (deduplicated), plus a total count for
       pagination.
     - Page size is clamped to 1-100 (default 50). Ordering is deterministic:
       newest account first, user ID as tiebreaker.
     - Search matches the account's display name or email (case-insensitive
       substring, literal match — SQL wildcards typed by the caller are
       escaped).
     - Church-level complimentary grants are EXCLUDED (hard filter
       `church_id IS NULL`), so a grant attached to a church never shows up as
       a person's personal access.
     - No private content is returned: no prayers, AI conversations, family
       details, device tokens, or authentication secrets. No paid-subscription
       status is inferred.

3. Security
   - The very first statement inside the function is
     `PERFORM public.owner_portal_access()`, the existing gate that raises an
     error unless the caller is an active app owner AND holds an `aal2` MFA
     session. It runs BEFORE any user data is read.
   - The function is SECURITY DEFINER with an empty search_path and fully
     qualified table references, so it can read `auth.users`,
     `public.profiles`, and `private.complimentary_access` without exposing
     those tables to callers.
   - Execution is revoked from PUBLIC, anon, and authenticated, then granted
     only to authenticated. The internal owner + MFA gate decides who
     actually receives data.
   - The function is STABLE (read-only; no writes).

4. Important Notes
   - This migration is additive only. Mobile app behavior is unchanged.
   - The function returns the same rows regardless of which owner calls it;
     it is intended for the website owner dashboard.
*/

CREATE OR REPLACE FUNCTION public.owner_list_users(
  p_search text DEFAULT NULL,
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  user_id uuid,
  display_name text,
  email text,
  account_created_at timestamptz,
  app_language text,
  onboarding_completed boolean,
  complimentary_scopes text[],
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
  v_search text;
BEGIN
  PERFORM public.owner_portal_access();

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
  v_offset := GREATEST(COALESCE(p_offset, 0), 0);

  IF p_search IS NULL OR BTRIM(p_search) = '' THEN
    v_search := NULL;
  ELSE
    -- Literal-match the search term inside LIKE, escaping wildcards.
    v_search := LOWER(BTRIM(p_search));
    v_search := REPLACE(v_search, '\', '\\');
    v_search := REPLACE(v_search, '%', '\%');
    v_search := REPLACE(v_search, '_', '\_');
  END IF;

  RETURN QUERY
  SELECT
    u.id AS user_id,
    (p.display_name)::text AS display_name,
    (u.email)::text AS email,
    (u.created_at)::timestamptz AS account_created_at,
    (p.app_language)::text AS app_language,
    COALESCE(p.onboarding_completed, false) AS onboarding_completed,
    ARRAY(
      SELECT DISTINCT (g.scope)::text
      FROM private.complimentary_access g
      WHERE g.profile_id = u.id
        AND g.church_id IS NULL
        AND g.active = true
        AND g.scope IN ('subscription', 'translation', 'full')
      ORDER BY 1
    ) AS complimentary_scopes,
    COUNT(*) OVER () AS total_count
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id
  WHERE v_search IS NULL
     OR LOWER(COALESCE(p.display_name, '')) LIKE '%' || v_search || '%' ESCAPE '\'
     OR LOWER(COALESCE((u.email)::text, '')) LIKE '%' || v_search || '%' ESCAPE '\'
  ORDER BY u.created_at DESC, u.id ASC
  LIMIT v_limit OFFSET v_offset;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.owner_list_users(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.owner_list_users(text, integer, integer) TO authenticated;
