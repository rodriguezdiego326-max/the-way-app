-- Private proposal after R6. Retain the old queue signature for existing clients.
BEGIN;
CREATE INDEX community_open_by_date ON public.community_abuse_reports(created_at,id)
 WHERE status <> 'resolved';
CREATE FUNCTION public.owner_community_page(p_after_at timestamptz,p_after_id uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 PERFORM private.require_app_owner();
 IF (p_after_at IS NULL) <> (p_after_id IS NULL) THEN RAISE EXCEPTION 'invalid_cursor'; END IF;
 WITH batch AS MATERIALIZED (
    SELECT r.*, (r.reporter_id=auth.uid() OR coalesce(r.reported_author=auth.uid(),false)
           OR EXISTS(SELECT 1 FROM private.app_admins aa WHERE aa.profile_id=r.reported_author AND aa.active)) AS conflict
    FROM public.community_abuse_reports r
    WHERE r.status <> 'resolved' AND
      (p_after_at IS NULL OR (r.created_at,r.id)>(p_after_at,p_after_id))
    ORDER BY r.created_at,r.id LIMIT 51
 ), page AS (
    SELECT r.id,r.surface,CASE WHEN NOT r.conflict THEN r.description END AS description,
      r.created_at,r.status,r.conflict,(p.id IS NOT NULL) AS actionable,
      p.title,p.description AS post_body,p.related_scripture
    FROM (SELECT * FROM batch ORDER BY created_at,id LIMIT 50) r
    LEFT JOIN public.shared_prayers p ON NOT r.conflict AND p.id=r.prayer_id AND p.profile_id=r.reported_author
      AND p.visibility='circle' AND p.xmin::text=r.post_version
 )
 SELECT jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at,q.id),'[]'::jsonb),
   'more',(SELECT count(*)>50 FROM batch)) INTO result FROM page q;
 RETURN result;
END $$;
CREATE OR REPLACE FUNCTION public.owner_community_queue() RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT public.owner_community_page(NULL,NULL)->'items'
$$;
REVOKE ALL ON FUNCTION public.owner_community_page(timestamptz,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.owner_community_page(timestamptz,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.owner_review_community_report(p_id uuid,p_action text)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.community_abuse_reports; action_time timestamptz:=clock_timestamp();
BEGIN
 PERFORM private.require_app_owner();
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'requires_read_committed'; END IF;
 SELECT * INTO r FROM public.community_abuse_reports WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR r.status='resolved' OR p_action IS NULL THEN RAISE EXCEPTION 'review_unavailable'; END IF;
 -- The reviewer must not adjudicate their own report or a reported staff post.
 IF r.reporter_id=auth.uid() OR r.reported_author=auth.uid()
   OR EXISTS(SELECT 1 FROM private.app_admins WHERE profile_id=r.reported_author AND active)
   THEN RAISE EXCEPTION 'independent_review_required' USING ERRCODE='42501'; END IF;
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
COMMIT;
