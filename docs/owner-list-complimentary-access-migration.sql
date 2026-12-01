-- ============================================================================
-- # Owner Dashboard: Read-Only Complimentary-Access Listing (owner_list_complimentary_access)
--
-- ## Purpose
-- Adds a NEW owner-dashboard data endpoint that lists complimentary-access
-- grants (personal and church) with owner + aal2 MFA enforcement, filtering,
-- literal search, and pagination. It is designed for the future website owner
-- dashboard and does NOT modify `public.list_complimentary_access()` or any
-- other function the mobile app depends on.
--
-- ## New Functions
-- - `public.owner_list_complimentary_access(p_kind text, p_status text, p_search text, p_limit integer, p_offset integer)`
--   - All parameters optional with defaults (kind/status NULL = no filter,
--     search NULL = no search, limit 25, offset 0).
--   - FIRST executable statement: `PERFORM public.owner_portal_access();`
--     This enforces (a) caller is an active APP_OWNER and (b) the session JWT
--     has aal = 'aal2'. Raises 'owner_required' or 'mfa_required' (SQLSTATE
--     42501) otherwise. No grant data is reachable without passing this gate.
--   - Read-only (STABLE), SECURITY DEFINER, `SET search_path TO ''`, and every
--     reference fully schema-qualified (public./private.).
--   - Returns one row per grant: grant_id, target_id (profile or church id),
--     kind ('person' or 'church'), label (church name, person display name, or
--     'SOLAPATH member' fallback), scope, active, note, updated_at, and
--     total_count (count of the FILTERED set, for pagination).
--   - Filters, validated before any data access:
--       p_kind   in ('person','church')          else SQLSTATE 22023
--       p_status in ('all','active','inactive')  else SQLSTATE 22023
--   - Search: input is trimmed, lowercased, and its LIKE wildcards (%, _) and
--     escape character (\) are escaped, so the search term matches LITERALLY.
--   - Pagination: page size clamped to 1..100 (default 25); offset clamped
--     to >= 0. Deterministic ordering: updated_at DESC, grant_id ASC.
--   - One row per grant: joins are to one-row-per-id primary keys
--     (public.profiles.id, public.church_profiles.id), and the existing table
--     constraint `complimentary_access_check` guarantees exactly one of
--     profile_id / church_id is set, so no join can duplicate a grant.
--
-- ## Security
-- - `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated` then
--   `GRANT EXECUTE ... TO authenticated` (Postgres grants EXECUTE to PUBLIC
--   on every new function by default, so the explicit REVOKE is mandatory).
-- - The `private.complimentary_access` table is only reachable here because
--   the function is SECURITY DEFINER; callers still must pass the owner+aal2
--   gate inside the function body.
--
-- ## Important Notes
-- 1. This is a CREATE of a NEW function name. `public.list_complimentary_access()`,
--    `public.owner_list_users(...)`, and all other existing functions are
--    byte-for-byte unchanged. Mobile app behavior is untouched.
-- 2. The BEGIN/COMMIT wrapper below is for direct psql review/execution.
--    When applying through the Supabase migration tool (apply_migration),
--    OMIT the BEGIN/COMMIT lines — the tool already wraps the migration in a
--    transaction and rejects explicit transaction control.
-- 3. No user records, emails, keys, or tokens are embedded in this file.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.owner_list_complimentary_access(
  p_kind text DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_search text DEFAULT NULL,
  p_limit integer DEFAULT 25,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  grant_id uuid,
  target_id uuid,
  kind text,
  label text,
  scope text,
  active boolean,
  note text,
  updated_at timestamptz,
  total_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_kind text;
  v_status text;
  v_active boolean;
  v_limit integer;
  v_offset integer;
  v_search text;
BEGIN
  -- Gate FIRST: owner + aal2. Nothing else executes until this passes.
  PERFORM public.owner_portal_access();

  -- Validate filter values (SQLSTATE 22023 = invalid_parameter_value).
  IF p_kind IS NOT NULL AND p_kind NOT IN ('person', 'church') THEN
    RAISE EXCEPTION 'invalid_kind' USING ERRCODE = '22023';
  END IF;
  IF p_status IS NOT NULL AND p_status NOT IN ('all', 'active', 'inactive') THEN
    RAISE EXCEPTION 'invalid_status' USING ERRCODE = '22023';
  END IF;

  v_kind := p_kind;
  v_status := p_status;

  IF v_status = 'active' THEN
    v_active := true;
  ELSIF v_status = 'inactive' THEN
    v_active := false;
  ELSE
    v_active := NULL; -- NULL or 'all': no active filter
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 25), 1), 100);
  v_offset := GREATEST(COALESCE(p_offset, 0), 0);

  IF p_search IS NULL OR BTRIM(p_search) = '' THEN
    v_search := NULL;
  ELSE
    v_search := LOWER(BTRIM(p_search));
    v_search := REPLACE(v_search, '\', '\\');
    v_search := REPLACE(v_search, '%', '\%');
    v_search := REPLACE(v_search, '_', '\_');
  END IF;

  RETURN QUERY
  WITH grants AS (
    SELECT
      g.id AS grant_id,
      COALESCE(g.profile_id, g.church_id) AS target_id,
      CASE WHEN g.profile_id IS NULL THEN 'church' ELSE 'person' END AS kind,
      COALESCE(c.name, p.display_name, 'SOLAPATH member') AS label,
      (g.scope)::text AS scope,
      g.active AS active,
      (g.note)::text AS note,
      g.updated_at AS updated_at
    FROM private.complimentary_access g
    LEFT JOIN public.profiles p
      ON p.id = g.profile_id
    LEFT JOIN public.church_profiles c
      ON c.id = g.church_id
  )
  SELECT
    gr.grant_id,
    (gr.target_id)::uuid AS target_id,
    (gr.kind)::text AS kind,
    (gr.label)::text AS label,
    (gr.scope)::text AS scope,
    gr.active AS active,
    (gr.note)::text AS note,
    (gr.updated_at)::timestamptz AS updated_at,
    COUNT(*) OVER () AS total_count
  FROM grants gr
  WHERE (v_kind IS NULL OR gr.kind = v_kind)
    AND (v_active IS NULL OR gr.active = v_active)
    AND (v_search IS NULL OR LOWER(gr.label) LIKE '%' || v_search || '%' ESCAPE '\')
  ORDER BY gr.updated_at DESC, gr.grant_id ASC
  LIMIT v_limit OFFSET v_offset;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.owner_list_complimentary_access(text, text, text, integer, integer)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.owner_list_complimentary_access(text, text, text, integer, integer)
  TO authenticated;

COMMIT;
