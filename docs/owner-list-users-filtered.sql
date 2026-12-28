-- Read-only owner directory filters. Target: tmdozaxdvammarxsxjai.
-- Existing owner_list_users and all table permissions remain unchanged.
-- Date bounds are inclusive lower / exclusive upper UTC instants.
-- Complimentary access means active personal grants, not paid status.
CREATE FUNCTION public.owner_list_users_filtered(
  p_search text DEFAULT NULL,
  p_onboarding_completed boolean DEFAULT NULL,
  p_created_from timestamptz DEFAULT NULL,
  p_created_before timestamptz DEFAULT NULL,
  p_complimentary text DEFAULT 'all',
  p_limit integer DEFAULT 25,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  user_id uuid, display_name text, email text,
  account_created_at timestamptz, app_language text,
  onboarding_completed boolean, complimentary_scopes text[], total_count bigint
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_search text;
  v_complimentary text;
  v_limit integer;
  v_offset integer;
BEGIN
  PERFORM public.owner_portal_access();
  v_complimentary := COALESCE(p_complimentary, 'all');
  IF v_complimentary NOT IN ('all','any','none','subscription','translation','full') THEN
    RAISE EXCEPTION 'invalid_complimentary_filter' USING ERRCODE = '22023';
  END IF;
  IF (p_created_from IS NOT NULL AND NOT isfinite(p_created_from))
     OR (p_created_before IS NOT NULL AND NOT isfinite(p_created_before))
     OR (p_created_from IS NOT NULL AND p_created_before IS NOT NULL AND p_created_from >= p_created_before) THEN
    RAISE EXCEPTION 'invalid_creation_date_range' USING ERRCODE = '22023';
  END IF;
  v_search := NULLIF(lower(btrim(p_search)), '');
  v_limit := LEAST(GREATEST(COALESCE(p_limit,25),1),100);
  v_offset := GREATEST(COALESCE(p_offset,0),0);

  RETURN QUERY
  SELECT u.id, p.display_name::text, u.email::text, u.created_at::timestamptz,
    p.app_language::text, COALESCE(p.onboarding_completed,false),
    grants.scopes, count(*) OVER ()
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id=u.id
  CROSS JOIN LATERAL (
    SELECT ARRAY(
      SELECT DISTINCT g.scope::text
      FROM private.complimentary_access g
      WHERE g.profile_id=u.id AND g.church_id IS NULL AND g.active=true
        AND g.scope IN ('subscription','translation','full')
      ORDER BY 1
    ) AS scopes
  ) grants
  WHERE (v_search IS NULL
    OR strpos(lower(COALESCE(p.display_name,'')),v_search)>0
    OR strpos(lower(COALESCE(u.email::text,'')),v_search)>0)
    AND (p_onboarding_completed IS NULL OR COALESCE(p.onboarding_completed,false)=p_onboarding_completed)
    AND (p_created_from IS NULL OR u.created_at>=p_created_from)
    AND (p_created_before IS NULL OR u.created_at<p_created_before)
    AND (v_complimentary='all'
      OR (v_complimentary='any' AND cardinality(grants.scopes)>0)
      OR (v_complimentary='none' AND cardinality(grants.scopes)=0)
      OR v_complimentary=ANY(grants.scopes))
  ORDER BY u.created_at DESC, u.id ASC
  LIMIT v_limit OFFSET v_offset;
END;
$function$;
REVOKE ALL ON FUNCTION public.owner_list_users_filtered(text,boolean,timestamptz,timestamptz,text,integer,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.owner_list_users_filtered(text,boolean,timestamptz,timestamptz,text,integer,integer) TO authenticated;
