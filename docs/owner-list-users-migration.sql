-- Owner user directory (read-only), for the website owner dashboard.
-- Proposed SQL only — NOT applied. Presented for review.

BEGIN;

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

COMMIT;
