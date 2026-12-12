-- Installed only by the guarded staging packager; not a production migration.
-- STABLE gives all reads in this function the calling statement's snapshot.
CREATE FUNCTION public.export_my_push_records_v1() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_actor uuid;
  v_devices integer;
  v_deliveries integer;
  v_result jsonb;
BEGIN
  v_actor := private.staging_export_actor();
  IF v_actor IS NULL THEN RAISE EXCEPTION 'data_export_unavailable'; END IF;
  SELECT count(*) INTO v_devices FROM (
    SELECT 1 FROM public.push_devices d WHERE d.profile_id = v_actor LIMIT 50001
  ) bounded;
  SELECT count(*) INTO v_deliveries FROM (
    SELECT 1 FROM public.push_deliveries d
    JOIN public.push_devices p ON p.id = d.push_device_id AND p.profile_id = v_actor
    JOIN public.activity_notifications n ON n.id = d.activity_notification_id AND n.recipient_profile_id = v_actor
    LIMIT 50001
  ) bounded;
  IF v_devices + v_deliveries > 50000 THEN RAISE EXCEPTION 'data_export_unavailable'; END IF;
  SELECT jsonb_build_object(
    'schema_version', 1, 'profile_id', v_actor,
    'table_counts', jsonb_build_object('push_devices', v_devices, 'push_deliveries', v_deliveries),
    'push_devices', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'platform', d.platform, 'environment', d.environment, 'enabled', d.enabled, 'app_build', d.app_build,
        'created_at', d.created_at, 'updated_at', d.updated_at, 'last_registered_at', d.last_registered_at, 'invalidated_at', d.invalidated_at
      ) ORDER BY d.id) FROM public.push_devices d WHERE d.profile_id = v_actor
    ), '[]'::jsonb),
    'push_deliveries', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'status', d.status, 'attempt_count', d.attempt_count, 'last_attempt_at', d.last_attempt_at, 'created_at', d.created_at, 'updated_at', d.updated_at
      ) ORDER BY d.id) FROM public.push_deliveries d
      JOIN public.push_devices p ON p.id = d.push_device_id AND p.profile_id = v_actor
      JOIN public.activity_notifications n ON n.id = d.activity_notification_id AND n.recipient_profile_id = v_actor
    ), '[]'::jsonb)
  ) INTO v_result;
  IF octet_length(v_result::text) > 26214400 THEN RAISE EXCEPTION 'data_export_unavailable'; END IF;
  RETURN v_result;
EXCEPTION WHEN OTHERS THEN
  -- Never expose provider diagnostics, raw fields, IDs or a partial projection.
  RAISE EXCEPTION 'data_export_unavailable' USING ERRCODE = '42501';
END;
$$;
REVOKE ALL ON FUNCTION public.export_my_push_records_v1() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.export_my_push_records_v1() TO authenticated;
