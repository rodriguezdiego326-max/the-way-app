-- Guarded rollback proposal only; do not run to mask a closure failure.
-- Restores only the two exact previous projection definitions on Staging V2.
DO $rollback$
BEGIN
 IF EXISTS(SELECT FROM account_closure.pending_auth) OR EXISTS(SELECT FROM account_closure.in_flight) OR billing_candidate.release_enabled() IS DISTINCT FROM false THEN RAISE EXCEPTION 'unsafe rollback'; END IF;
 IF md5(pg_get_functiondef('email_history_export_candidate.export_email_history()'::regprocedure)) IS DISTINCT FROM 'd0129f2a5f424a5600c38db391e13a06' OR md5(pg_get_functiondef('preference_export_candidate.export_preferences()'::regprocedure)) IS DISTINCT FROM '2d50e56c0fc4051cc0a4666683cf6172' THEN RAISE EXCEPTION 'export definition drift'; END IF;
END;
$rollback$;
CREATE OR REPLACE FUNCTION email_history_export_candidate.export_email_history()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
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
END $function$
;
CREATE OR REPLACE FUNCTION preference_export_candidate.export_preferences()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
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
END $function$
;

