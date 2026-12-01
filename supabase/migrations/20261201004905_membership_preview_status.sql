-- Private lookup returns only the caller's personal grant flags, never church or other user grants.
CREATE FUNCTION private.membership_preview_status() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object(
  'owner', private.is_app_owner(),
  'subscription', public.resolve_complimentary_access(auth.uid(),null,'subscription'),
  'translation', public.resolve_complimentary_access(auth.uid(),null,'translation')
 );
END; $$;
REVOKE ALL ON FUNCTION private.membership_preview_status() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.membership_preview_status() TO authenticated;
CREATE FUNCTION public.get_my_membership_preview_status() RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT private.membership_preview_status();
$$;
REVOKE ALL ON FUNCTION public.get_my_membership_preview_status() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_my_membership_preview_status() TO authenticated;
