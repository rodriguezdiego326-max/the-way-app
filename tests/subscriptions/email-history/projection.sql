-- Offline candidate; install only after actual target/Auth/role review.
CREATE SCHEMA email_history_export_candidate;
REVOKE ALL ON SCHEMA email_history_export_candidate FROM PUBLIC,anon,service_role;
CREATE FUNCTION email_history_export_candidate.export_email_history() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid(); claims jsonb:=auth.jwt(); sid uuid; expiry numeric; enrollments jsonb; unsubscribe_tests jsonb;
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
 SELECT coalesce(jsonb_agg(jsonb_build_object('enrolled_at',enrolled_at,'revoked_at',revoked_at)),'[]'::jsonb)
 INTO enrollments FROM private.communication_email_enrollments WHERE profile_id=actor;
 SELECT coalesce(jsonb_agg(jsonb_build_object('issued_at',issued_at,'expires_at',expires_at,'used_at',used_at)),'[]'::jsonb)
 INTO unsubscribe_tests FROM private.communication_email_unsubscribe_tests WHERE profile_id=actor;
 IF expiry<=extract(epoch FROM clock_timestamp()) OR NOT EXISTS (SELECT 1 FROM auth.sessions WHERE id=sid AND user_id=actor AND (not_after IS NULL OR not_after>clock_timestamp())) THEN
  RAISE EXCEPTION 'export_authentication_required' USING ERRCODE='42501';
 END IF;
 RETURN jsonb_build_object('schema_version',1,'communication_email_enrollments',enrollments,'communication_email_unsubscribe_tests',unsubscribe_tests);
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA email_history_export_candidate FROM PUBLIC,anon,service_role;
GRANT USAGE ON SCHEMA email_history_export_candidate TO authenticated;
GRANT EXECUTE ON FUNCTION email_history_export_candidate.export_email_history() TO authenticated;
