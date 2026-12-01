-- # Owner Dashboard: Read-Only Complimentary-Access Listing (owner_list_complimentary_access)
--
-- 1. Purpose
--    New owner-dashboard data endpoint listing complimentary-access grants
--    (personal and church) with owner + aal2 MFA enforcement, optional
--    filters (kind, status, literal search), clamped pagination, and a
--    filtered total_count for paging. Does NOT modify
--    public.list_complimentary_access() or any function the mobile app uses.
--
-- 2. New Function
--    public.owner_list_complimentary_access(p_kind text DEFAULT NULL,
--      p_status text DEFAULT NULL, p_search text DEFAULT NULL,
--      p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
--    Returns TABLE(grant_id uuid, target_id uuid, kind text, label text,
--      scope text, active boolean, note text, updated_at timestamptz,
--      total_count bigint).
--    - First executable statement: PERFORM public.owner_portal_access();
--      enforces active APP_OWNER and aal = 'aal2' (raises 'owner_required' /
--      'mfa_required', SQLSTATE 42501).
--    - STABLE, SECURITY DEFINER, SET search_path TO '', fully qualified refs.
--    - p_kind in ('person','church'); p_status in ('all','active','inactive');
--      invalid values raise SQLSTATE 22023.
--    - Search term trimmed/lowercased; \, %, _ escaped (literal match).
--    - Page size clamped 1..100 (default 25); offset >= 0.
--    - Ordering: updated_at DESC, grant_id ASC (deterministic).
--    - One row per grant: joins hit primary keys only, and the table
--      constraint complimentary_access_check guarantees exactly one of
--      profile_id / church_id is set.
--
-- 3. Security
--    - REVOKE EXECUTE FROM PUBLIC, anon, authenticated;
--      GRANT EXECUTE TO authenticated (Postgres grants EXECUTE to PUBLIC on
--      new functions by default, so the explicit REVOKE is mandatory).
--    - private.complimentary_access is reachable only because the function
--      is SECURITY DEFINER; the owner+aal2 gate runs inside every call.
--
-- 4. Important Notes
--    - New function name only; list_complimentary_access(),
--      owner_list_users(...), and all other functions are unchanged.
--    - No user records, emails, keys, or tokens are embedded in this file.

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
