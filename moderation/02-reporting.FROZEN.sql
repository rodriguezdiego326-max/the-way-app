-- REVIEW ONLY. Do not apply this migration to any connected/live project.
-- Dedicated minimal abuse intake. No history scraping, no automatic notifications,
-- no third-party transmission, no user-controlled reporter IDs or status.
BEGIN;

CREATE TABLE public.community_abuse_reports (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  client_request_id uuid NOT NULL,
  surface text NOT NULL CHECK (surface IN ('together', 'church', 'family', 'general')),
  description text NOT NULL CHECK (pg_catalog.char_length(pg_catalog.btrim(description)) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'reviewed', 'resolved')),
  reviewed_at timestamptz,
  CHECK ((status = 'new' AND reviewed_at IS NULL) OR (status <> 'new' AND reviewed_at IS NOT NULL)),
  UNIQUE (reporter_id, client_request_id)
);
ALTER TABLE public.community_abuse_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.community_abuse_reports FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.community_abuse_reports TO service_role;
GRANT UPDATE (status, reviewed_at) ON TABLE public.community_abuse_reports TO service_role;
CREATE INDEX community_abuse_reports_queue_idx ON public.community_abuse_reports (status, created_at);
CREATE INDEX community_abuse_reports_rate_idx ON public.community_abuse_reports (reporter_id, created_at DESC);

CREATE FUNCTION public.submit_community_report(p_request_id uuid, p_surface text, p_description text)
RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_id uuid;
  v_previous_surface text;
  v_previous_description text;
  v_body text := pg_catalog.btrim(p_description);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'authentication_required';
  END IF;
  IF p_request_id IS NULL OR p_surface IS NULL OR
      p_surface NOT IN ('together', 'church', 'family', 'general')
      OR v_body IS NULL OR pg_catalog.char_length(v_body) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'invalid_report';
  END IF;
  -- Serialize a caller's report requests to make the rate limit and dedup atomic.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_uid::text, 723014));
  SELECT id, surface, description INTO v_id, v_previous_surface, v_previous_description
    FROM public.community_abuse_reports
    WHERE reporter_id = v_uid AND client_request_id = p_request_id;
  IF FOUND THEN
    IF v_previous_surface <> p_surface OR v_previous_description <> v_body THEN
      RAISE EXCEPTION 'report_request_conflict';
    END IF;
    RETURN v_id;
  END IF;
  IF (SELECT count(*) FROM public.community_abuse_reports
      WHERE reporter_id = v_uid
      AND created_at > pg_catalog.clock_timestamp() - interval '10 minutes') >= 10 THEN
    RAISE EXCEPTION 'report_rate_limited';
  END IF;
  INSERT INTO public.community_abuse_reports(reporter_id, client_request_id, surface, description)
  VALUES(v_uid, p_request_id, p_surface, v_body) RETURNING id INTO v_id;
  RETURN v_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.submit_community_report(uuid, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_community_report(uuid, text, text) TO authenticated;
COMMIT;
