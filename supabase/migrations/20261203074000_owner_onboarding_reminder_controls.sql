-- Owner-triggered reminder checks. Existing sender retains all recipient safeguards.
CREATE TABLE private.owner_onboarding_reminder_requests (
 request_key uuid PRIMARY KEY,
 requested_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 network_request_id bigint NOT NULL
);
ALTER TABLE private.owner_onboarding_reminder_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.owner_onboarding_reminder_requests FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.owner_request_onboarding_reminders(p_request_key uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v_existing private.owner_onboarding_reminder_requests%ROWTYPE; v_id bigint; v_last timestamptz;
BEGIN
 PERFORM public.owner_portal_access();
 IF p_request_key IS NULL THEN RAISE EXCEPTION 'request_key_required' USING ERRCODE='22004'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(736091,1);
 SELECT * INTO v_existing FROM private.owner_onboarding_reminder_requests WHERE request_key=p_request_key;
 IF FOUND THEN
  IF v_existing.requested_by IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'request_not_found' USING ERRCODE='42501'; END IF;
  RETURN jsonb_build_object('status','already_queued','request_key',p_request_key);
 END IF;
 IF (SELECT mode FROM private.onboarding_reminder_rollout WHERE id=1) IS DISTINCT FROM 'production' THEN
  RAISE EXCEPTION 'reminders_not_in_production' USING ERRCODE='55000';
 END IF;
 SELECT max(requested_at) INTO v_last FROM private.owner_onboarding_reminder_requests;
 IF v_last > clock_timestamp()-interval '5 minutes' THEN
  RETURN jsonb_build_object('status','rate_limited','retry_after_seconds',greatest(1,ceil(extract(epoch FROM v_last+interval '5 minutes'-clock_timestamp()))::integer));
 END IF;
 v_id := private.enqueue_onboarding_reminder_tick();
 IF v_id IS NULL THEN RAISE EXCEPTION 'reminders_disabled' USING ERRCODE='55000'; END IF;
 INSERT INTO private.owner_onboarding_reminder_requests(request_key,requested_by,network_request_id)
 VALUES(p_request_key,auth.uid(),v_id);
 RETURN jsonb_build_object('status','queued','request_key',p_request_key);
END;
$fn$;
REVOKE ALL ON FUNCTION public.owner_request_onboarding_reminders(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.owner_request_onboarding_reminders(uuid) TO authenticated;

CREATE FUNCTION public.owner_get_onboarding_reminder_request(p_request_key uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v_request private.owner_onboarding_reminder_requests%ROWTYPE; v_response record; v_body jsonb; v_counts jsonb:='{}'; v_key text; v_value numeric;
BEGIN
 PERFORM public.owner_portal_access();
 SELECT * INTO v_request FROM private.owner_onboarding_reminder_requests WHERE request_key=p_request_key AND requested_by=auth.uid();
 IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
 SELECT status_code,timed_out,content INTO v_response FROM net._http_response WHERE id=v_request.network_request_id;
 IF NOT FOUND THEN
  RETURN jsonb_build_object('status',CASE WHEN now()>v_request.requested_at+interval '3 minutes' THEN 'unknown' ELSE 'pending' END);
 END IF;
 IF v_response.timed_out OR v_response.status_code IS DISTINCT FROM 200 THEN
  RETURN jsonb_build_object('status','unknown');
 END IF;
 BEGIN v_body:=v_response.content::jsonb; EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('status','unknown'); END;
 IF v_body->'ok' IS DISTINCT FROM 'true'::jsonb OR v_body->>'status' IS NULL OR v_body->>'status' NOT IN ('dispatched','stopped','claim_failed') THEN RETURN jsonb_build_object('status','unknown'); END IF;
 FOREACH v_key IN ARRAY ARRAY['claimed','authorized','accepted','failed','unknown','recording_failures'] LOOP
  IF jsonb_typeof(v_body->v_key) IS DISTINCT FROM 'number' THEN RETURN jsonb_build_object('status','unknown'); END IF;
  v_value:=(v_body->>v_key)::numeric;
  IF v_value<0 OR v_value>200 OR trunc(v_value)<>v_value THEN RETURN jsonb_build_object('status','unknown'); END IF;
  v_counts:=v_counts||jsonb_build_object(v_key,v_value);
 END LOOP;
 RETURN jsonb_build_object('status','completed','sender_status',v_body->>'status','counts',v_counts);
END;
$fn$;
REVOKE ALL ON FUNCTION public.owner_get_onboarding_reminder_request(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.owner_get_onboarding_reminder_request(uuid) TO authenticated;
