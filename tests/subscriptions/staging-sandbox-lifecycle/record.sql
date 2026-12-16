-- SOLAPATH Staging V2 only. Record verified Sandbox events for isolated review.
BEGIN;

CREATE FUNCTION public.billing_record_sandbox_lifecycle(
  p_id uuid,
  p_hash text,
  p_signed timestamptz,
  p_type text,
  p_kind text,
  p_original text,
  p_transaction text
)
RETURNS text
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT CASE WHEN billing_candidate.release_enabled() IS FALSE
    THEN billing_candidate.record_notification(
      'Sandbox', p_id, p_hash, p_signed, p_type, p_kind, p_original, p_transaction
    )
    ELSE 'unknown'
  END;
$function$;

REVOKE ALL ON FUNCTION public.billing_record_sandbox_lifecycle(
  uuid, text, timestamptz, text, text, text, text
) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.billing_record_sandbox_lifecycle(
  uuid, text, timestamptz, text, text, text, text
) TO service_role;

COMMIT;
