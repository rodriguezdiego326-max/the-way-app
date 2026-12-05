-- Read-only account-level snapshot. Never invokes claim, authorize, or send.
-- One primary reason per auth account in CASE priority order; includes test accounts.
-- Ready means eligible for a future claim at this snapshot, not reserved or delivered.
CREATE OR REPLACE FUNCTION public.owner_onboarding_reminder_eligibility()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $function$
DECLARE v_result jsonb;
BEGIN
 PERFORM public.owner_portal_access();
 WITH facts AS (
 SELECT u.id, p.onboarding_completed, s.user_id AS enrolled_user,
 s.status AS state_status,s.consent_active,s.enrolled_at,
 r.mode, EXISTS(SELECT 1 FROM private.onboarding_reminder_test_accounts t WHERE t.user_id=u.id) allowlisted,
 d1.status AS first_status,d1.resolved_at AS first_accepted_at,
 CASE WHEN d1.status='accepted' THEN 2 ELSE 1 END AS stage,
 d.id AS delivery_id,d.status,d.attempts,d.failure_kind,d.next_retry_at,d.lease_expires_at,
 dv.usable,dv.zoned,dv.in_window
 FROM auth.users u LEFT JOIN public.profiles p ON p.id=u.id
 LEFT JOIN private.onboarding_reminder_state s ON s.user_id=u.id
 LEFT JOIN private.onboarding_reminder_rollout r ON r.id=1
 LEFT JOIN private.onboarding_reminder_deliveries d1 ON d1.user_id=u.id AND d1.reminder_stage=1
 LEFT JOIN private.onboarding_reminder_deliveries d
 ON d.user_id=u.id AND d.reminder_stage=CASE WHEN d1.status='accepted' THEN 2 ELSE 1 END
 CROSS JOIN LATERAL (
 SELECT count(*) AS usable,
 count(*) FILTER(WHERE z.name IS NOT NULL) AS zoned,
 count(*) FILTER(WHERE CASE WHEN z.name IS NOT NULL THEN
 extract(hour FROM (now() AT TIME ZONE z.name)) BETWEEN 16 AND 19 ELSE false END) AS in_window
 FROM private.onboarding_reminder_devices dev
 LEFT JOIN pg_catalog.pg_timezone_names z ON z.name=dev.device_timezone
 WHERE dev.user_id=u.id AND dev.enabled AND dev.invalidated_at IS NULL
 ) dv
 ), classified AS (
 SELECT CASE
 WHEN onboarding_completed IS TRUE OR state_status='completed' THEN 'completed'
 WHEN enrolled_user IS NULL THEN 'not_enrolled'
 WHEN consent_active IS NOT TRUE OR state_status='withdrawn' THEN 'consent_inactive'
 WHEN state_status IS DISTINCT FROM 'enrolled' OR enrolled_at IS NULL THEN 'needs_review'
 WHEN status='accepted' THEN 'sequence_finished'
 WHEN attempts>=3 AND status IS DISTINCT FROM 'claimed' THEN 'retry_limit'
 WHEN status='failed' AND failure_kind='permanent' THEN 'permanent_failure'
 WHEN status='claimed' AND lease_expires_at>=now() THEN 'processing'
 WHEN status='claimed' AND lease_expires_at<now() THEN 'lease_recovery'
 WHEN delivery_id IS NOT NULL AND
 (status NOT IN ('pending','failed','unknown') OR status IS NULL OR
 (status='failed' AND failure_kind IS DISTINCT FROM 'retryable') OR
 (status IN ('failed','unknown') AND next_retry_at IS NULL)) THEN 'needs_review'
 WHEN mode IS NULL OR mode NOT IN ('production','test_only') THEN 'rollout_disabled'
 WHEN mode='test_only' AND NOT allowlisted THEN 'not_allowlisted'
 WHEN now()<enrolled_at+interval '24 hours' THEN 'waiting_24h'
 WHEN stage=2 AND first_accepted_at IS NULL THEN 'needs_review'
 WHEN stage=2 AND now()<first_accepted_at+interval '7 days' THEN 'waiting_followup'
 WHEN status IN ('failed','unknown') AND next_retry_at>now() THEN 'retry_delay'
 WHEN usable=0 THEN 'no_device'
 WHEN zoned=0 THEN 'unknown_timezone'
 WHEN in_window=0 THEN 'outside_hours'
 ELSE 'ready' END AS reason FROM facts
 ), keys(reason) AS (
 VALUES ('completed'),('not_enrolled'),('consent_inactive'),('needs_review'),
 ('sequence_finished'),('retry_limit'),('permanent_failure'),('processing'),
 ('lease_recovery'),('rollout_disabled'),('not_allowlisted'),('waiting_24h'),
 ('waiting_followup'),('retry_delay'),('no_device'),('unknown_timezone'),('outside_hours'),('ready')
 ), counts AS (
 SELECT k.reason,count(c.reason) AS n FROM keys k LEFT JOIN classified c ON c.reason=k.reason GROUP BY k.reason
 )
 SELECT jsonb_build_object('as_of',statement_timestamp(),'total_accounts',(SELECT count(*) FROM facts),
 'counts',jsonb_object_agg(reason,n)) INTO v_result FROM counts;
 RETURN v_result;
END;
$function$;
REVOKE ALL ON FUNCTION public.owner_onboarding_reminder_eligibility() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.owner_onboarding_reminder_eligibility() TO authenticated;
COMMENT ON FUNCTION public.owner_onboarding_reminder_eligibility() IS 'Owner+aal2 aggregate account eligibility. One primary reason per account, includes tests. Read-only snapshot, not reserved claims or delivery guarantees. Schedule status reported separately.';
