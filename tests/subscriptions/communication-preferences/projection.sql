-- Offline candidate; install only after actual target/Auth/role review.
CREATE SCHEMA preference_export_candidate;
REVOKE ALL ON SCHEMA preference_export_candidate FROM PUBLIC,anon,service_role;
CREATE FUNCTION preference_export_candidate.export_preferences() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid(); claims jsonb:=auth.jwt(); sid uuid; expiry numeric; result jsonb;
BEGIN
 BEGIN
  sid:=(claims->>'session_id')::uuid;
  expiry:=(claims->>'exp')::numeric;
 EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
  RAISE EXCEPTION 'export_authentication_required' USING ERRCODE='42501';
 END;
 IF actor IS NULL OR claims->>'role' IS DISTINCT FROM 'authenticated'
 OR claims->>'sub' IS DISTINCT FROM actor::text OR sid IS NULL OR expiry IS NULL
 OR expiry::text IN ('NaN','Infinity','-Infinity') OR expiry<=extract(epoch FROM clock_timestamp())
 THEN RAISE EXCEPTION 'export_authentication_required' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM auth.users WHERE id=actor AND deleted_at IS NULL AND NOT coalesce(is_anonymous,false) AND (banned_until IS NULL OR banned_until<=clock_timestamp()) FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'export_authentication_required' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM auth.sessions WHERE id=sid AND user_id=actor
 AND (not_after IS NULL OR not_after>clock_timestamp()) FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'export_authentication_required' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('channel',channel,'opted_in',opted_in,'updated_at',updated_at) ORDER BY channel),'[]'::jsonb)
 INTO result FROM private.communication_preferences WHERE profile_id=actor;
 IF expiry<=extract(epoch FROM clock_timestamp()) OR NOT EXISTS (SELECT 1 FROM auth.sessions WHERE id=sid AND user_id=actor AND (not_after IS NULL OR not_after>clock_timestamp())) THEN
  RAISE EXCEPTION 'export_authentication_required' USING ERRCODE='42501';
 END IF;
 RETURN jsonb_build_object('schema_version',1,'communication_preferences',result);
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA preference_export_candidate FROM PUBLIC,anon,service_role;
GRANT USAGE ON SCHEMA preference_export_candidate TO authenticated;
GRANT EXECUTE ON FUNCTION preference_export_candidate.export_preferences() TO authenticated;
