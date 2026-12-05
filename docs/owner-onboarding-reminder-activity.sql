-- Read-only owner reporting. Cron success is not APNs acceptance.
CREATE OR REPLACE FUNCTION public.owner_onboarding_reminder_activity()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE v_mode text; v_job jsonb; v_counts jsonb;
BEGIN
  PERFORM public.owner_portal_access();
  SELECT r.mode INTO v_mode FROM private.onboarding_reminder_rollout r WHERE r.id=1;
  SELECT jsonb_build_object('active',j.active,'schedule',j.schedule,
    'last_status',CASE WHEN r.status IN ('starting','running','sending','connecting','succeeded','failed') THEN r.status WHEN r.status IS NULL THEN NULL ELSE 'unknown' END,
    'last_started_at',r.start_time,'last_finished_at',r.end_time)
  INTO v_job FROM cron.job j
  LEFT JOIN LATERAL (
    SELECT d.status,d.start_time,d.end_time FROM cron.job_run_details d
    WHERE d.jobid=j.jobid ORDER BY d.start_time DESC NULLS LAST,d.runid DESC LIMIT 1
  ) r ON true WHERE j.jobname='solapath-onboarding-reminder-hourly';
  SELECT jsonb_build_object('total',count(*),
    'accepted',count(*) FILTER (WHERE d.status='accepted'),
    'failed',count(*) FILTER (WHERE d.status='failed'),
    'unknown',count(*) FILTER (WHERE d.status='unknown'),
    'pending',count(*) FILTER (WHERE d.status='pending'),
    'claimed',count(*) FILTER (WHERE d.status='claimed'),
    'other',count(*) FILTER (WHERE d.status NOT IN ('accepted','failed','unknown','pending','claimed') OR d.status IS NULL))
  INTO v_counts FROM private.onboarding_reminder_deliveries d;
  RETURN jsonb_build_object('as_of',statement_timestamp(),
    'rollout_mode',CASE WHEN v_mode IN ('disabled','test_only','production') THEN v_mode ELSE 'unknown' END,
    'job',v_job,'stage_counts',v_counts);
END;
$function$;
REVOKE ALL ON FUNCTION public.owner_onboarding_reminder_activity() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.owner_onboarding_reminder_activity() TO authenticated;
COMMENT ON FUNCTION public.owner_onboarding_reminder_activity() IS 'Owner+aal2 read-only aggregate reporting. Current retained stage states, including tests, not per-run or all-time send totals. Cron success is not sender or device-delivery success.';
