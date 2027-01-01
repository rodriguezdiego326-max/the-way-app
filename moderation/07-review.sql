-- Isolated proposal only. Preserve the R5 queue and service API. Use existing owner MFA.
BEGIN;
ALTER TABLE public.community_abuse_reports ADD COLUMN prayer_id uuid, ADD COLUMN reported_author uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 ADD COLUMN post_version text, ADD COLUMN resolved_at timestamptz, ADD COLUMN disposition text CHECK(disposition IN ('closed','removed','removed_restricted'));
-- Only references. Do not copy a prayer into the reports table.
CREATE FUNCTION public.report_circle_prayer(p_request_id uuid,p_prayer_id uuid,p_description text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); previous public.community_abuse_reports; author uuid; version_id text; receipt uuid;
BEGIN
 IF me IS NULL OR p_prayer_id IS NULL OR p_request_id IS NULL THEN RAISE EXCEPTION 'invalid_report'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(me::text,723014));
 SELECT * INTO previous FROM public.community_abuse_reports WHERE reporter_id=me AND client_request_id=p_request_id;
 IF FOUND THEN
   IF previous.prayer_id IS DISTINCT FROM p_prayer_id OR previous.description IS DISTINCT FROM btrim(p_description) THEN
     RAISE EXCEPTION 'report_request_conflict';
   END IF;
   RETURN previous.id;
 END IF;
 SELECT p.profile_id,p.xmin::text INTO author,version_id FROM public.shared_prayers p
 WHERE p.id=p_prayer_id AND p.visibility='circle' AND p.profile_id<>me AND private.is_circle_member(p.circle_id)
 AND private.circle_pair_allowed(p.profile_id) FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'post_unavailable' USING ERRCODE='42501'; END IF;
 receipt:=public.submit_community_report(p_request_id,'together',p_description);
 UPDATE public.community_abuse_reports SET prayer_id=p_prayer_id,reported_author=author,post_version=version_id WHERE id=receipt;
 RETURN receipt;
END $$;

CREATE FUNCTION public.my_community_report_status(p_id uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT status FROM public.community_abuse_reports WHERE id=p_id AND reporter_id=auth.uid()
$$;
CREATE FUNCTION public.owner_community_queue() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 PERFORM private.require_app_owner();
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at,q.id),'[]'::jsonb) INTO result FROM (
   SELECT r.id,r.surface,r.description,r.created_at,r.status,
     (p.id IS NOT NULL) AS actionable,p.title,p.description AS post_body,p.related_scripture
   FROM public.community_abuse_reports r LEFT JOIN public.shared_prayers p
    ON p.id=r.prayer_id AND p.profile_id=r.reported_author AND p.visibility='circle' AND p.xmin::text=r.post_version
   WHERE r.status<>'resolved' ORDER BY r.created_at,r.id LIMIT 50
 ) q;
 RETURN result;
END $$;

CREATE FUNCTION public.owner_review_community_report(p_id uuid,p_action text)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.community_abuse_reports; action_time timestamptz:=clock_timestamp();
BEGIN
 PERFORM private.require_app_owner();
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'requires_read_committed'; END IF;
 SELECT * INTO r FROM public.community_abuse_reports WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR r.status='resolved' OR p_action IS NULL THEN RAISE EXCEPTION 'review_unavailable'; END IF;
 IF p_action='review' AND r.status='new' THEN
   UPDATE public.community_abuse_reports SET status='reviewed',reviewed_at=action_time WHERE id=r.id;
   RETURN 'reviewed';
 END IF;
 IF r.status<>'reviewed' OR p_action NOT IN ('closed','removed','removed_restricted') THEN RAISE EXCEPTION 'invalid_decision'; END IF;
 IF p_action IN ('removed','removed_restricted') THEN
   IF r.reported_author IS NULL OR r.reported_author=auth.uid() OR r.reporter_id=auth.uid()
     OR EXISTS(SELECT 1 FROM private.app_admins WHERE profile_id=r.reported_author AND active)
     THEN RAISE EXCEPTION 'independent_review_required'; END IF;
   PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(r.reported_author::text,836052));
   -- A changed, withdrawn or deleted post must be reviewed anew. No arbitrary target parameter.
   DELETE FROM public.shared_prayers p WHERE p.id=r.prayer_id AND p.profile_id=r.reported_author
     AND p.visibility='circle' AND p.xmin::text=r.post_version;
   IF NOT FOUND THEN RAISE EXCEPTION 'post_changed'; END IF;
   IF p_action='removed_restricted' THEN
     INSERT INTO private.community_service_restrictions(profile_id,restricted,reason_code) VALUES(r.reported_author,true,'abuse')
       ON CONFLICT(profile_id) DO UPDATE SET restricted=true,reason_code='abuse',updated_at=clock_timestamp();
   END IF;
 END IF;
 UPDATE public.community_abuse_reports SET status='resolved',resolved_at=clock_timestamp(),disposition=p_action WHERE id=r.id;
 RETURN 'resolved';
END $$;
REVOKE ALL ON FUNCTION public.report_circle_prayer(uuid,uuid,text),public.my_community_report_status(uuid),public.owner_community_queue(),public.owner_review_community_report(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.report_circle_prayer(uuid,uuid,text),public.my_community_report_status(uuid),public.owner_community_queue(),public.owner_review_community_report(uuid,text) TO authenticated;
COMMIT;
