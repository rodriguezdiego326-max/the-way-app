-- R8 regular app. Review only, after R7. No account receives any role here.
BEGIN;
CREATE TABLE private.safety_backups (
 profile_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 active_until timestamptz NOT NULL, enabled boolean NOT NULL DEFAULT false);
CREATE TABLE private.safety_items (
 kind text NOT NULL, item uuid NOT NULL, writer uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 revision uuid NOT NULL DEFAULT gen_random_uuid(), hidden boolean NOT NULL DEFAULT false,
 PRIMARY KEY(kind,item));
CREATE TABLE private.safety_events (
 report_id uuid NOT NULL REFERENCES public.community_abuse_reports(id) ON DELETE CASCADE,
 action text NOT NULL CHECK(action IN ('review','closed','removed','removed_restricted')),
 operator_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(report_id,action));
ALTER TABLE private.safety_backups ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.safety_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.safety_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.safety_backups,private.safety_items,private.safety_events FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.community_abuse_reports ADD COLUMN item_kind text, ADD COLUMN item_key uuid,
 ADD COLUMN independent boolean NOT NULL DEFAULT false,ADD COLUMN urgent boolean NOT NULL DEFAULT false;
CREATE INDEX safety_unreviewed ON public.community_abuse_reports(urgent,created_at) WHERE status='new';
-- Revocation and expiry are checked on every queue read and decision. No administrator grant.
CREATE FUNCTION private.is_backup() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM private.safety_backups WHERE profile_id=auth.uid() AND enabled AND active_until>statement_timestamp())
$$;
CREATE FUNCTION public.is_safety_reviewer() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS(SELECT 1 FROM auth.users u WHERE u.id=auth.uid() AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=statement_timestamp())) AND public.community_access_allowed() AND
 (private.is_backup() OR EXISTS(SELECT 1 FROM private.app_admins WHERE profile_id=auth.uid() AND active AND role='APP_OWNER'))
$$;
CREATE FUNCTION private.require_safety() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT public.is_safety_reviewer() THEN RAISE EXCEPTION 'app_owner_required' USING ERRCODE='42501'; END IF;
 IF auth.jwt()->>'aal' IS DISTINCT FROM 'aal2' THEN RAISE EXCEPTION 'mfa_required' USING ERRCODE='42501'; END IF;
END $$;
CREATE FUNCTION private.conflicted(reporter uuid,author uuid,independent boolean) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT reporter=auth.uid() OR coalesce(author=auth.uid(),false) OR
 ((independent OR EXISTS(SELECT 1 FROM private.app_admins WHERE profile_id=author AND active))
  AND (NOT private.is_backup() OR EXISTS(SELECT 1 FROM private.app_admins WHERE profile_id=auth.uid() AND active)))
$$;
-- Content stays in its original table. A removal hides the item without cascading into other people's notes.
CREATE FUNCTION private.safety_track() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE writer_id uuid:=auth.uid(); field text; changed boolean:=false;
BEGIN
 IF TG_OP='DELETE' THEN DELETE FROM private.safety_items WHERE kind=TG_TABLE_NAME AND item=OLD.id;RETURN OLD;END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.id<>NEW.id THEN RAISE EXCEPTION 'immutable_item'; END IF;
  FOREACH field IN ARRAY string_to_array(TG_ARGV[0],',') LOOP
    IF to_jsonb(NEW)->field IS DISTINCT FROM to_jsonb(OLD)->field THEN changed:=true;EXIT;END IF;
  END LOOP;
  UPDATE private.safety_items SET revision=gen_random_uuid(),writer=CASE WHEN changed AND writer_id IS DISTINCT FROM writer THEN NULL ELSE writer END
    WHERE kind=TG_TABLE_NAME AND item=NEW.id;
  IF FOUND THEN RETURN NEW; END IF;
  writer_id:=NULL; -- A partial edit of an unattributed record cannot establish sole authorship.
 END IF;
 INSERT INTO private.safety_items(kind,item,writer) VALUES(TG_TABLE_NAME,NEW.id,writer_id);
 RETURN NEW;
END $$;
CREATE FUNCTION private.safety_visible(k text,i uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT NOT EXISTS(SELECT 1 FROM private.safety_items s WHERE s.kind=k AND s.item=i AND
   (s.hidden OR NOT private.circle_pair_allowed(s.writer)))
$$;
CREATE TRIGGER safety_track AFTER INSERT OR UPDATE OR DELETE ON public.shared_reflections FOR EACH ROW EXECUTE FUNCTION private.safety_track('body');
CREATE POLICY safety_hide ON public.shared_reflections AS RESTRICTIVE FOR SELECT TO authenticated USING (private.safety_visible('shared_reflections',id));
CREATE TRIGGER safety_track AFTER INSERT OR UPDATE OR DELETE ON public.circle_check_ins FOR EACH ROW EXECUTE FUNCTION private.safety_track('state,note');
CREATE POLICY safety_hide ON public.circle_check_ins AS RESTRICTIVE FOR SELECT TO authenticated USING (private.safety_visible('circle_check_ins',id));
CREATE TRIGGER safety_track AFTER INSERT OR UPDATE OR DELETE ON public.circle_sermon_discussions FOR EACH ROW EXECUTE FUNCTION private.safety_track('sermon_title,discussion_body,scripture_references');
CREATE POLICY safety_hide ON public.circle_sermon_discussions AS RESTRICTIVE FOR SELECT TO authenticated USING (private.safety_visible('circle_sermon_discussions',id));
CREATE TRIGGER safety_track AFTER INSERT OR UPDATE OR DELETE ON public.shared_scripture_studies FOR EACH ROW EXECUTE FUNCTION private.safety_track('passage_reference,reading_objective,observe_prompt,understand_prompt,discuss_prompt,apply_prompt,prayer_prompt,go_deeper_prompt');
CREATE POLICY safety_hide ON public.shared_scripture_studies AS RESTRICTIVE FOR SELECT TO authenticated USING (private.safety_visible('shared_scripture_studies',id));
CREATE TRIGGER safety_track AFTER INSERT OR UPDATE OR DELETE ON public.encouragements FOR EACH ROW EXECUTE FUNCTION private.safety_track('action_type,message,scripture_reference');
CREATE POLICY safety_hide ON public.encouragements AS RESTRICTIVE FOR SELECT TO authenticated USING (private.safety_visible('encouragements',id));
CREATE TRIGGER safety_track AFTER INSERT OR UPDATE OR DELETE ON public.group_discussions FOR EACH ROW EXECUTE FUNCTION private.safety_track('topic,body');
CREATE POLICY safety_hide ON public.group_discussions AS RESTRICTIVE FOR SELECT TO authenticated USING (private.safety_visible('group_discussions',id));
CREATE TRIGGER safety_track AFTER INSERT OR UPDATE OR DELETE ON public.church_prayer_items FOR EACH ROW EXECUTE FUNCTION private.safety_track('title,description,category');
CREATE POLICY safety_hide ON public.church_prayer_items AS RESTRICTIVE FOR SELECT TO authenticated USING (private.safety_visible('church_prayer_items',id));
CREATE TRIGGER safety_track AFTER INSERT OR UPDATE OR DELETE ON public.church_studies FOR EACH ROW EXECUTE FUNCTION private.safety_track('title,description');
CREATE POLICY safety_hide ON public.church_studies AS RESTRICTIVE FOR SELECT TO authenticated USING (private.safety_visible('church_studies',id));
CREATE TRIGGER safety_track AFTER INSERT OR UPDATE OR DELETE ON public.church_study_assignments FOR EACH ROW EXECUTE FUNCTION private.safety_track('week_label,passage_reference,reading_objective,discussion_questions,prayer_focus');
CREATE POLICY safety_hide ON public.church_study_assignments AS RESTRICTIVE FOR SELECT TO authenticated USING (private.safety_visible('church_study_assignments',id));
CREATE TRIGGER safety_track AFTER INSERT OR UPDATE OR DELETE ON public.sermons FOR EACH ROW EXECUTE FUNCTION private.safety_track('title,speaker,passage,series');
CREATE POLICY safety_hide ON public.sermons AS RESTRICTIVE FOR SELECT TO authenticated USING (private.safety_visible('sermons',id));
CREATE TRIGGER safety_track AFTER INSERT OR UPDATE OR DELETE ON public.family_prayers FOR EACH ROW EXECUTE FUNCTION private.safety_track('title,description,related_scripture');
CREATE POLICY safety_hide ON public.family_prayers AS RESTRICTIVE FOR SELECT TO authenticated USING (private.safety_visible('family_prayers',id));
CREATE TRIGGER safety_track AFTER INSERT OR UPDATE OR DELETE ON public.family_prayer_updates FOR EACH ROW EXECUTE FUNCTION private.safety_track('body');
CREATE POLICY safety_hide ON public.family_prayer_updates AS RESTRICTIVE FOR SELECT TO authenticated USING (private.safety_visible('family_prayer_updates',id));
CREATE TRIGGER safety_track AFTER INSERT OR UPDATE OR DELETE ON public.family_sermon_discussions FOR EACH ROW EXECUTE FUNCTION private.safety_track('sermon_title,main_point,scripture_references,discussion_question,discussion_body');
CREATE POLICY safety_hide ON public.family_sermon_discussions AS RESTRICTIVE FOR SELECT TO authenticated USING (private.safety_visible('family_sermon_discussions',id));
CREATE TRIGGER safety_track AFTER INSERT OR UPDATE OR DELETE ON public.family_walks FOR EACH ROW EXECUTE FUNCTION private.safety_track('topic,passage_reference,reading_instruction,parent_prep,main_truth,biblical_context,reformed_foundation,words_children_may_ask,common_misunderstanding,one_thing_to_emphasize,age_questions,application,prayer_guide');
CREATE POLICY safety_hide ON public.family_walks AS RESTRICTIVE FOR SELECT TO authenticated USING (private.safety_visible('family_walks',id));

CREATE TRIGGER safety_track AFTER INSERT OR UPDATE OR DELETE ON public.circles FOR EACH ROW EXECUTE FUNCTION private.safety_track('name,description');
CREATE TRIGGER safety_track AFTER INSERT OR UPDATE OR DELETE ON public.church_profiles FOR EACH ROW EXECUTE FUNCTION private.safety_track('name,city,website');
CREATE TRIGGER safety_track AFTER INSERT OR UPDATE OR DELETE ON public.church_groups FOR EACH ROW EXECUTE FUNCTION private.safety_track('name,description,meeting_day');
CREATE TRIGGER safety_track AFTER INSERT OR UPDATE OR DELETE ON public.family_profiles FOR EACH ROW EXECUTE FUNCTION private.safety_track('family_name');
CREATE TRIGGER safety_track AFTER INSERT OR UPDATE OR DELETE ON public.family_members FOR EACH ROW EXECUTE FUNCTION private.safety_track('nickname');
-- Only reported, still-shared content can be returned. Never return account identifiers to the reviewer.
CREATE FUNCTION private.safety_target(k text,i uuid,viewer uuid)
RETURNS TABLE(surface text,writer uuid,ver text,excerpt text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 CASE k
 WHEN 'shared_reflections' THEN RETURN QUERY
 SELECT 'together'::text,s.writer,coalesce(s.revision::text,'legacy:'||t.xmin::text),left(concat_ws(E'\n',t.body::text),8000)
 FROM public.shared_reflections t LEFT JOIN private.safety_items s ON s.kind=k AND s.item=t.id
 WHERE t.id=i AND NOT coalesce(s.hidden,false) AND (EXISTS(SELECT 1 FROM public.circle_members m WHERE m.circle_id=t.circle_id AND m.profile_id=viewer) AND t.visibility='circle');
 WHEN 'circle_check_ins' THEN RETURN QUERY
 SELECT 'together'::text,s.writer,coalesce(s.revision::text,'legacy:'||t.xmin::text),left(concat_ws(E'\n',t.state::text,t.note::text),8000)
 FROM public.circle_check_ins t LEFT JOIN private.safety_items s ON s.kind=k AND s.item=t.id
 WHERE t.id=i AND NOT coalesce(s.hidden,false) AND (EXISTS(SELECT 1 FROM public.circle_members m WHERE m.circle_id=t.circle_id AND m.profile_id=viewer) AND (t.visibility='circle' OR (t.visibility='leader_only' AND EXISTS(SELECT 1 FROM public.circle_members m WHERE m.circle_id=t.circle_id AND m.profile_id=viewer AND m.role IN ('OWNER','LEADER','PASTOR','CHURCH_LEADER')))));
 WHEN 'circle_sermon_discussions' THEN RETURN QUERY
 SELECT 'together'::text,s.writer,coalesce(s.revision::text,'legacy:'||t.xmin::text),left(concat_ws(E'\n',t.sermon_title::text,t.discussion_body::text,t.scripture_references::text),8000)
 FROM public.circle_sermon_discussions t LEFT JOIN private.safety_items s ON s.kind=k AND s.item=t.id
 WHERE t.id=i AND NOT coalesce(s.hidden,false) AND (EXISTS(SELECT 1 FROM public.circle_members m WHERE m.circle_id=t.circle_id AND m.profile_id=viewer));
 WHEN 'shared_scripture_studies' THEN RETURN QUERY
 SELECT 'together'::text,s.writer,coalesce(s.revision::text,'legacy:'||t.xmin::text),left(concat_ws(E'\n',t.passage_reference::text,t.reading_objective::text,t.observe_prompt::text,t.understand_prompt::text,t.discuss_prompt::text,t.apply_prompt::text,t.prayer_prompt::text,t.go_deeper_prompt::text),8000)
 FROM public.shared_scripture_studies t LEFT JOIN private.safety_items s ON s.kind=k AND s.item=t.id
 WHERE t.id=i AND NOT coalesce(s.hidden,false) AND (EXISTS(SELECT 1 FROM public.circle_members m WHERE m.circle_id=t.circle_id AND m.profile_id=viewer));
 WHEN 'encouragements' THEN RETURN QUERY
 SELECT 'together'::text,s.writer,coalesce(s.revision::text,'legacy:'||t.xmin::text),left(concat_ws(E'\n',t.action_type::text,t.message::text,t.scripture_reference::text),8000)
 FROM public.encouragements t LEFT JOIN private.safety_items s ON s.kind=k AND s.item=t.id
 WHERE t.id=i AND NOT coalesce(s.hidden,false) AND (t.to_profile_id=viewer);
 WHEN 'group_discussions' THEN RETURN QUERY
 SELECT 'church'::text,s.writer,coalesce(s.revision::text,'legacy:'||t.xmin::text),left(concat_ws(E'\n',t.topic::text,t.body::text),8000)
 FROM public.group_discussions t LEFT JOIN private.safety_items s ON s.kind=k AND s.item=t.id
 WHERE t.id=i AND NOT coalesce(s.hidden,false) AND (EXISTS(SELECT 1 FROM public.church_groups g JOIN public.church_memberships m ON m.church_id=g.church_id
 WHERE g.id=t.group_id AND m.membership_status='member' AND m.profile_id=viewer AND (g.leader_profile_id=viewer OR m.verified_church_role IN ('PASTOR','CHURCH_ADMIN') OR EXISTS(SELECT 1 FROM public.church_group_memberships gm WHERE gm.group_id=g.id AND gm.profile_id=viewer AND gm.status='joined'))));
 WHEN 'church_prayer_items' THEN RETURN QUERY
 SELECT 'church'::text,s.writer,coalesce(s.revision::text,'legacy:'||t.xmin::text),left(concat_ws(E'\n',t.title::text,t.description::text,t.category::text),8000)
 FROM public.church_prayer_items t LEFT JOIN private.safety_items s ON s.kind=k AND s.item=t.id
 WHERE t.id=i AND NOT coalesce(s.hidden,false) AND (EXISTS(SELECT 1 FROM public.church_memberships m WHERE m.church_id=t.church_id AND m.profile_id=viewer));
 WHEN 'church_studies' THEN RETURN QUERY
 SELECT 'church'::text,s.writer,coalesce(s.revision::text,'legacy:'||t.xmin::text),left(concat_ws(E'\n',t.title::text,t.description::text),8000)
 FROM public.church_studies t LEFT JOIN private.safety_items s ON s.kind=k AND s.item=t.id
 WHERE t.id=i AND NOT coalesce(s.hidden,false) AND (EXISTS(SELECT 1 FROM public.church_memberships m WHERE m.church_id=t.church_id AND m.profile_id=viewer) AND t.status='published' AND EXISTS(SELECT 1 FROM public.church_memberships m WHERE m.church_id=t.church_id AND m.profile_id=viewer AND m.membership_status='member'));
 WHEN 'church_study_assignments' THEN RETURN QUERY
 SELECT 'church'::text,s.writer,coalesce(s.revision::text,'legacy:'||t.xmin::text),left(concat_ws(E'\n',t.week_label::text,t.passage_reference::text,t.reading_objective::text,t.discussion_questions::text,t.prayer_focus::text),8000)
 FROM public.church_study_assignments t LEFT JOIN private.safety_items s ON s.kind=k AND s.item=t.id
 WHERE t.id=i AND NOT coalesce(s.hidden,false) AND (EXISTS(SELECT 1 FROM public.church_studies cs JOIN public.church_memberships m ON m.church_id=cs.church_id WHERE cs.id=t.church_study_id AND cs.status='published' AND m.membership_status='member' AND m.profile_id=viewer AND NOT EXISTS(SELECT 1 FROM private.safety_items h WHERE h.kind='church_studies' AND h.item=cs.id AND h.hidden)));
 WHEN 'sermons' THEN RETURN QUERY
 SELECT 'church'::text,s.writer,coalesce(s.revision::text,'legacy:'||t.xmin::text),left(concat_ws(E'\n',t.title::text,t.speaker::text,t.passage::text,t.series::text),8000)
 FROM public.sermons t LEFT JOIN private.safety_items s ON s.kind=k AND s.item=t.id
 WHERE t.id=i AND NOT coalesce(s.hidden,false) AND (EXISTS(SELECT 1 FROM public.church_memberships m WHERE m.church_id=t.church_id AND m.profile_id=viewer) AND t.church_id IS NOT NULL);
 WHEN 'family_prayers' THEN RETURN QUERY
 SELECT 'family'::text,s.writer,coalesce(s.revision::text,'legacy:'||t.xmin::text),left(concat_ws(E'\n',t.title::text,t.description::text,t.related_scripture::text),8000)
 FROM public.family_prayers t LEFT JOIN private.safety_items s ON s.kind=k AND s.item=t.id
 WHERE t.id=i AND NOT coalesce(s.hidden,false) AND (EXISTS(SELECT 1 FROM public.family_account_memberships m WHERE m.family_profile_id=t.family_profile_id AND m.profile_id=viewer) AND (SELECT count(*) FROM public.family_account_memberships m WHERE m.family_profile_id=t.family_profile_id)>1);
 WHEN 'family_prayer_updates' THEN RETURN QUERY
 SELECT 'family'::text,s.writer,coalesce(s.revision::text,'legacy:'||t.xmin::text),left(concat_ws(E'\n',t.body::text),8000)
 FROM public.family_prayer_updates t LEFT JOIN private.safety_items s ON s.kind=k AND s.item=t.id
 WHERE t.id=i AND NOT coalesce(s.hidden,false) AND (EXISTS(SELECT 1 FROM public.family_prayers fp WHERE fp.id=t.family_prayer_id AND EXISTS(SELECT 1 FROM public.family_account_memberships m WHERE m.family_profile_id=fp.family_profile_id AND m.profile_id=viewer) AND (SELECT count(*) FROM public.family_account_memberships m WHERE m.family_profile_id=fp.family_profile_id)>1 AND NOT EXISTS(SELECT 1 FROM private.safety_items h WHERE h.kind='family_prayers' AND h.item=fp.id AND h.hidden)));
 WHEN 'family_sermon_discussions' THEN RETURN QUERY
 SELECT 'family'::text,s.writer,coalesce(s.revision::text,'legacy:'||t.xmin::text),left(concat_ws(E'\n',t.sermon_title::text,t.main_point::text,t.scripture_references::text,t.discussion_question::text,t.discussion_body::text),8000)
 FROM public.family_sermon_discussions t LEFT JOIN private.safety_items s ON s.kind=k AND s.item=t.id
 WHERE t.id=i AND NOT coalesce(s.hidden,false) AND (EXISTS(SELECT 1 FROM public.family_account_memberships m WHERE m.family_profile_id=t.family_profile_id AND m.profile_id=viewer) AND (SELECT count(*) FROM public.family_account_memberships m WHERE m.family_profile_id=t.family_profile_id)>1);
 WHEN 'family_walks' THEN RETURN QUERY
 SELECT 'family'::text,s.writer,coalesce(s.revision::text,'legacy:'||t.xmin::text),left(concat_ws(E'\n',t.topic::text,t.passage_reference::text,t.reading_instruction::text,t.parent_prep::text,t.main_truth::text,t.biblical_context::text,t.reformed_foundation::text,t.words_children_may_ask::text,t.common_misunderstanding::text,t.one_thing_to_emphasize::text,t.age_questions::text,t.application::text,t.prayer_guide::text),8000)
 FROM public.family_walks t LEFT JOIN private.safety_items s ON s.kind=k AND s.item=t.id
 WHERE t.id=i AND NOT coalesce(s.hidden,false) AND (EXISTS(SELECT 1 FROM public.family_account_memberships m WHERE m.family_profile_id=t.family_profile_id AND m.profile_id=viewer) AND (SELECT count(*) FROM public.family_account_memberships m WHERE m.family_profile_id=t.family_profile_id)>1);

 WHEN 'profiles' THEN RETURN QUERY
 SELECT 'general'::text,t.id,t.xmin::text,left(concat_ws(E'\n',t.display_name),8000)
 FROM public.profiles t LEFT JOIN private.safety_items s ON s.kind=k AND s.item=t.id
 WHERE t.id=i AND t.display_name IS NOT NULL AND ((EXISTS(SELECT 1 FROM public.circle_members m JOIN public.circle_members v USING(circle_id) WHERE m.profile_id=t.id AND v.profile_id=viewer)
 OR EXISTS(SELECT 1 FROM public.family_account_memberships m JOIN public.family_account_memberships v USING(family_profile_id) WHERE m.profile_id=t.id AND v.profile_id=viewer)));
 WHEN 'circles' THEN RETURN QUERY
 SELECT 'together'::text,s.writer,t.xmin::text,left(concat_ws(E'\n',t.name,t.description),8000)
 FROM public.circles t LEFT JOIN private.safety_items s ON s.kind=k AND s.item=t.id
 WHERE t.id=i AND true AND (EXISTS(SELECT 1 FROM public.circle_members m WHERE m.circle_id=t.id AND m.profile_id=viewer));
 WHEN 'church_profiles' THEN RETURN QUERY
 SELECT 'church'::text,s.writer,t.xmin::text,left(concat_ws(E'\n',t.name,t.city,t.website),8000)
 FROM public.church_profiles t LEFT JOIN private.safety_items s ON s.kind=k AND s.item=t.id
 WHERE t.id=i AND t.source='user_created' AND (EXISTS(SELECT 1 FROM public.church_memberships m WHERE m.church_id=t.id AND m.profile_id=viewer));
 WHEN 'church_groups' THEN RETURN QUERY
 SELECT 'church'::text,s.writer,t.xmin::text,left(concat_ws(E'\n',t.name,t.description,t.meeting_day),8000)
 FROM public.church_groups t LEFT JOIN private.safety_items s ON s.kind=k AND s.item=t.id
 WHERE t.id=i AND true AND (EXISTS(SELECT 1 FROM public.church_groups g JOIN public.church_memberships m ON m.church_id=g.church_id
 WHERE g.id=t.id AND m.membership_status='member' AND m.profile_id=viewer AND (g.leader_profile_id=viewer OR m.verified_church_role IN ('PASTOR','CHURCH_ADMIN') OR EXISTS(SELECT 1 FROM public.church_group_memberships gm WHERE gm.group_id=g.id AND gm.profile_id=viewer AND gm.status='joined'))));
 WHEN 'family_profiles' THEN RETURN QUERY
 SELECT 'family'::text,s.writer,t.xmin::text,left(concat_ws(E'\n',t.family_name),8000)
 FROM public.family_profiles t LEFT JOIN private.safety_items s ON s.kind=k AND s.item=t.id
 WHERE t.id=i AND true AND (EXISTS(SELECT 1 FROM public.family_account_memberships m WHERE m.family_profile_id=t.id AND m.profile_id=viewer) AND (SELECT count(*) FROM public.family_account_memberships m WHERE m.family_profile_id=t.id)>1);
 WHEN 'family_members' THEN RETURN QUERY
 SELECT 'family'::text,s.writer,t.xmin::text,left(concat_ws(E'\n',t.nickname),8000)
 FROM public.family_members t LEFT JOIN private.safety_items s ON s.kind=k AND s.item=t.id
 WHERE t.id=i AND t.nickname IS NOT NULL AND (EXISTS(SELECT 1 FROM public.family_account_memberships m WHERE m.family_profile_id=t.family_profile_id AND m.profile_id=viewer) AND (SELECT count(*) FROM public.family_account_memberships m WHERE m.family_profile_id=t.family_profile_id)>1);
 ELSE RETURN;
 END CASE;
END $$;

CREATE FUNCTION public.report_shared_item(p_request_id uuid,p_kind text,p_item uuid,p_description text,p_independent boolean,p_urgent boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); prev public.community_abuse_reports; target record; receipt uuid; category text;
BEGIN
 IF me IS NULL OR p_request_id IS NULL OR p_kind IS NULL OR p_independent IS NULL OR p_urgent IS NULL THEN RAISE EXCEPTION 'invalid_report'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(me::text,723014));
 SELECT * INTO prev FROM public.community_abuse_reports WHERE reporter_id=me AND client_request_id=p_request_id;
 IF FOUND THEN
   IF prev.item_kind IS DISTINCT FROM p_kind OR coalesce(prev.item_key,prev.prayer_id) IS DISTINCT FROM p_item OR prev.description IS DISTINCT FROM btrim(p_description)
      OR prev.independent<>p_independent OR prev.urgent<>p_urgent THEN RAISE EXCEPTION 'report_request_conflict'; END IF;
   RETURN prev.id;
 END IF;
 IF p_kind='shared_prayers' THEN
   receipt:=public.report_circle_prayer(p_request_id,p_item,p_description);
   UPDATE public.community_abuse_reports SET item_kind=p_kind,independent=p_independent,urgent=p_urgent WHERE id=receipt;
 ELSIF p_item IS NULL AND p_kind IN ('general','together','church','family','ask','live','recording') THEN
   category:=CASE WHEN p_kind='live' THEN 'church' WHEN p_kind IN ('ask','recording') THEN 'general' ELSE p_kind END;
   receipt:=public.submit_community_report(p_request_id,category,p_description);
   UPDATE public.community_abuse_reports SET item_kind=p_kind,independent=p_independent,urgent=p_urgent WHERE id=receipt;
 ELSE
   SELECT * INTO target FROM private.safety_target(p_kind,p_item,me);
   IF NOT FOUND OR target.writer=me OR NOT private.circle_pair_allowed(target.writer) THEN RAISE EXCEPTION 'post_unavailable' USING ERRCODE='42501';END IF;
   receipt:=public.submit_community_report(p_request_id,target.surface,p_description);
   UPDATE public.community_abuse_reports SET item_kind=p_kind,item_key=p_item,reported_author=target.writer,post_version=target.ver,independent=p_independent,urgent=p_urgent WHERE id=receipt;
 END IF;
 RETURN receipt;
END $$;
-- Receipt-bound personal protection for a known writer. Never accept a client-supplied account ID.
CREATE FUNCTION public.block_reported_writer(p_id uuid,p_block boolean) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE peer_id uuid; me uuid:=auth.uid();
BEGIN
 SELECT reported_author INTO peer_id FROM public.community_abuse_reports WHERE id=p_id AND reporter_id=me;
 IF peer_id IS NULL OR peer_id=me OR p_block IS NULL THEN RAISE EXCEPTION 'member_unavailable';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(least(me,peer_id)::text||greatest(me,peer_id)::text,7132));
 IF p_block THEN INSERT INTO private.circle_blocks VALUES(me,peer_id) ON CONFLICT DO NOTHING;
 ELSE DELETE FROM private.circle_blocks WHERE viewer=me AND peer=peer_id; END IF;
 RETURN p_block;
END $$;

-- Recheck existing content under the writer lock before adding a second adult.
CREATE FUNCTION private.check_family_sharing() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f uuid:=NEW.family_profile_id; rec jsonb;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'requires_read_committed'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(f::text,1));
 IF NOT EXISTS(SELECT 1 FROM public.family_account_memberships WHERE family_profile_id=f AND profile_id<>NEW.profile_id) THEN RETURN NEW;END IF;
 FOR rec IN SELECT to_jsonb(t) FROM public.family_profiles t WHERE t.id=f AND NOT EXISTS(SELECT 1 FROM private.safety_items s WHERE s.kind='family_profiles' AND s.item=t.id AND s.hidden) LOOP
  PERFORM private.check_community_fields(rec,string_to_array('family_name,current_study',','));
 END LOOP;
 FOR rec IN SELECT to_jsonb(t) FROM public.family_sermon_discussions t WHERE t.family_profile_id=f AND NOT EXISTS(SELECT 1 FROM private.safety_items s WHERE s.kind='family_sermon_discussions' AND s.item=t.id AND s.hidden) LOOP
  PERFORM private.check_community_fields(rec,string_to_array('sermon_title,main_point,scripture_references,discussion_question,discussion_body',','));
 END LOOP;
 FOR rec IN SELECT to_jsonb(t) FROM public.family_prayers t WHERE t.family_profile_id=f AND NOT EXISTS(SELECT 1 FROM private.safety_items s WHERE s.kind='family_prayers' AND s.item=t.id AND s.hidden) LOOP
  PERFORM private.check_community_fields(rec,string_to_array('title,description,related_scripture',','));
 END LOOP;
 FOR rec IN SELECT to_jsonb(t) FROM public.family_prayer_updates t WHERE t.family_prayer_id IN (SELECT id FROM public.family_prayers WHERE family_profile_id=f) AND NOT EXISTS(SELECT 1 FROM private.safety_items s WHERE s.kind='family_prayer_updates' AND s.item=t.id AND s.hidden) LOOP
  PERFORM private.check_community_fields(rec,string_to_array('body',','));
 END LOOP;
 FOR rec IN SELECT to_jsonb(t) FROM public.family_walks t WHERE t.family_profile_id=f AND NOT EXISTS(SELECT 1 FROM private.safety_items s WHERE s.kind='family_walks' AND s.item=t.id AND s.hidden) LOOP
  PERFORM private.check_community_fields(rec,string_to_array('topic,passage_reference,reading_instruction,parent_prep,main_truth,biblical_context,reformed_foundation,words_children_may_ask,common_misunderstanding,one_thing_to_emphasize,age_questions,application,prayer_guide',','));
 END LOOP;
 FOR rec IN SELECT to_jsonb(t) FROM public.family_members t WHERE t.family_profile_id=f AND NOT EXISTS(SELECT 1 FROM private.safety_items s WHERE s.kind='family_members' AND s.item=t.id AND s.hidden) LOOP
  PERFORM private.check_community_fields(rec,string_to_array('nickname,relationship,learning_preferences,current_topics',','));
 END LOOP;
 FOR rec IN SELECT to_jsonb(t) FROM public.family_journey_progress t WHERE t.family_profile_id=f AND NOT EXISTS(SELECT 1 FROM private.safety_items s WHERE s.kind='family_journey_progress' AND s.item=t.id AND s.hidden) LOOP
  PERFORM private.check_community_fields(rec,string_to_array('lesson_title,pathway',','));
 END LOOP;

 RETURN NEW;
END $$;
CREATE TRIGGER safety_before_share BEFORE INSERT ON public.family_account_memberships FOR EACH ROW EXECUTE FUNCTION private.check_family_sharing();
CREATE FUNCTION private.check_shared_label() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='INSERT' OR OLD.display_name IS DISTINCT FROM NEW.display_name THEN
   IF TG_OP='UPDATE' AND NEW.display_name IS NOT NULL THEN PERFORM private.assert_community_contributor(); END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER safety_label BEFORE INSERT OR UPDATE OF display_name ON public.profiles FOR EACH ROW EXECUTE FUNCTION private.check_shared_label();
CREATE POLICY safety_block_activity ON public.activity_notifications AS RESTRICTIVE FOR SELECT TO authenticated USING(private.circle_pair_allowed(actor_profile_id));
CREATE OR REPLACE FUNCTION public.owner_community_page(p_after_at timestamptz,p_after_id uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; prev_urgent boolean;
BEGIN
 PERFORM private.require_safety();
 IF (p_after_at IS NULL) <> (p_after_id IS NULL) THEN RAISE EXCEPTION 'invalid_cursor'; END IF;
 IF p_after_id IS NOT NULL THEN
   SELECT urgent INTO prev_urgent FROM public.community_abuse_reports WHERE id=p_after_id AND created_at=p_after_at;
   IF NOT FOUND THEN RAISE EXCEPTION 'invalid_cursor'; END IF;
 END IF;
 WITH batch AS MATERIALIZED (
    SELECT r.*, private.conflicted(r.reporter_id,r.reported_author,r.independent) AS conflict
    FROM public.community_abuse_reports r
    WHERE r.status <> 'resolved' AND
      (p_after_at IS NULL OR (NOT r.urgent,r.created_at,r.id)>(NOT prev_urgent,p_after_at,p_after_id))
    ORDER BY r.urgent DESC,r.created_at,r.id LIMIT 51
 ), page AS (
    SELECT r.id,r.surface,CASE WHEN NOT r.conflict THEN r.description END AS description,
      r.created_at,r.status,r.conflict,r.urgent,CASE WHEN NOT r.conflict THEN r.item_kind END AS item_kind,
      (p.id IS NOT NULL OR x.ver IS NOT NULL) AS actionable,
      (NOT r.conflict AND r.reported_author IS NOT NULL) AS can_restrict,
      p.title,coalesce(p.description,x.excerpt) AS post_body,p.related_scripture
    FROM (SELECT * FROM batch ORDER BY urgent DESC,created_at,id LIMIT 50) r
    LEFT JOIN public.shared_prayers p ON NOT r.conflict AND p.id=r.prayer_id AND p.profile_id=r.reported_author
      AND p.visibility='circle' AND p.xmin::text=r.post_version
      AND EXISTS (SELECT 1 FROM public.circle_members m WHERE m.circle_id=p.circle_id AND m.profile_id=r.reporter_id)
    LEFT JOIN LATERAL private.safety_target(r.item_kind,r.item_key,r.reporter_id) x
       ON NOT r.conflict AND x.ver=r.post_version AND x.writer IS NOT DISTINCT FROM r.reported_author
 )
 SELECT jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.urgent DESC,q.created_at,q.id),'[]'::jsonb),
   'more',(SELECT count(*)>50 FROM batch),
   'last_check',(SELECT max(checked_at) FROM private.safety_checks),
   'backup',EXISTS(SELECT 1 FROM private.safety_backups b WHERE enabled AND active_until>statement_timestamp()
     AND NOT EXISTS(SELECT 1 FROM private.app_admins a WHERE a.profile_id=b.profile_id AND a.active)
     AND NOT EXISTS(SELECT 1 FROM private.community_service_restrictions s WHERE s.profile_id=b.profile_id AND s.restricted)),
   'urgent',(SELECT count(*) FROM public.community_abuse_reports WHERE urgent AND status<>'resolved'),
   'overdue',(SELECT count(*) FROM public.community_abuse_reports WHERE status<>'resolved' AND created_at<=statement_timestamp()-interval '24 hours')) INTO result FROM page q;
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
 PERFORM private.require_safety();
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'requires_read_committed'; END IF;
 SELECT * INTO r FROM public.community_abuse_reports WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR r.status='resolved' OR p_action IS NULL THEN RAISE EXCEPTION 'review_unavailable'; END IF;
 -- The reviewer must not adjudicate their own report or a reported staff post.
 IF private.conflicted(r.reporter_id,r.reported_author,r.independent) THEN RAISE EXCEPTION 'independent_review_required' USING ERRCODE='42501'; END IF;
 IF p_action NOT IN ('review','closed','removed','removed_restricted') THEN RAISE EXCEPTION 'invalid_decision'; END IF;
 INSERT INTO private.safety_events(report_id,action,operator_id) VALUES(r.id,p_action,auth.uid());
 IF p_action='review' AND r.status='new' THEN
   UPDATE public.community_abuse_reports SET status='reviewed',reviewed_at=action_time WHERE id=r.id;
   RETURN 'reviewed';
 END IF;
 IF r.status<>'reviewed' OR p_action NOT IN ('closed','removed','removed_restricted') THEN RAISE EXCEPTION 'invalid_decision'; END IF;
 IF p_action IN ('removed','removed_restricted') THEN
   IF r.reported_author IS NULL AND p_action='removed_restricted' THEN RAISE EXCEPTION 'independent_review_required'; END IF;
   IF r.reported_author IS NOT NULL THEN
     PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(r.reported_author::text,836052));
   END IF;
   IF r.prayer_id IS NOT NULL THEN
     DELETE FROM public.shared_prayers p WHERE p.id=r.prayer_id AND p.profile_id=r.reported_author
       AND p.visibility='circle' AND p.xmin::text=r.post_version
       AND EXISTS (SELECT 1 FROM public.circle_members m WHERE m.circle_id=p.circle_id AND m.profile_id=r.reporter_id);
     IF NOT FOUND THEN RAISE EXCEPTION 'post_changed'; END IF;
   ELSIF r.item_kind IN ('profiles','circles','church_profiles','church_groups','family_profiles','family_members','shared_reflections','circle_check_ins','circle_sermon_discussions','shared_scripture_studies','encouragements','group_discussions','church_prayer_items','church_studies','church_study_assignments','sermons','family_prayers','family_prayer_updates','family_sermon_discussions','family_walks') AND r.item_key IS NOT NULL THEN
     EXECUTE format('SELECT id FROM public.%I WHERE id=$1 FOR UPDATE',r.item_kind) USING r.item_key;
     IF NOT EXISTS(SELECT 1 FROM private.safety_target(r.item_kind,r.item_key,r.reporter_id) x
                   WHERE x.ver=r.post_version AND x.writer IS NOT DISTINCT FROM r.reported_author) THEN RAISE EXCEPTION 'post_changed'; END IF;
     IF r.item_kind IN ('profiles','circles','church_profiles','church_groups','family_profiles','family_members') THEN
       CASE r.item_kind
       WHEN 'profiles' THEN UPDATE public.profiles SET display_name=NULL WHERE id=r.item_key AND xmin::text=r.post_version;
       WHEN 'circles' THEN UPDATE public.circles SET name='Circle',description=NULL WHERE id=r.item_key AND xmin::text=r.post_version;
       WHEN 'church_profiles' THEN UPDATE public.church_profiles SET name='Church',city=NULL,website=NULL WHERE id=r.item_key AND xmin::text=r.post_version;
       WHEN 'church_groups' THEN UPDATE public.church_groups SET name='Group',description=NULL,meeting_day=NULL WHERE id=r.item_key AND xmin::text=r.post_version;
       WHEN 'family_profiles' THEN UPDATE public.family_profiles SET family_name='Family' WHERE id=r.item_key AND xmin::text=r.post_version;
       WHEN 'family_members' THEN UPDATE public.family_members SET nickname=NULL WHERE id=r.item_key AND xmin::text=r.post_version;
       END CASE;
     ELSIF r.post_version LIKE 'legacy:%' THEN
       INSERT INTO private.safety_items(kind,item,hidden) VALUES(r.item_kind,r.item_key,true) ON CONFLICT DO NOTHING;
     ELSE
       UPDATE private.safety_items SET hidden=true WHERE kind=r.item_kind AND item=r.item_key AND revision::text=r.post_version AND NOT hidden;
     END IF;
     IF NOT FOUND THEN RAISE EXCEPTION 'post_changed'; END IF;
   ELSE RAISE EXCEPTION 'post_changed'; END IF;
   IF p_action='removed_restricted' THEN
     INSERT INTO private.community_service_restrictions(profile_id,restricted,reason_code) VALUES(r.reported_author,true,'abuse')
       ON CONFLICT(profile_id) DO UPDATE SET restricted=true,reason_code='abuse',updated_at=clock_timestamp();
   END IF;
 END IF;
 UPDATE public.community_abuse_reports SET status='resolved',resolved_at=clock_timestamp(),disposition=p_action WHERE id=r.id;
 RETURN 'resolved';
END $$;
REVOKE ALL ON FUNCTION private.is_backup() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.is_safety_reviewer() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.is_safety_reviewer() TO authenticated;
REVOKE ALL ON FUNCTION private.require_safety() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.conflicted(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.safety_track() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.safety_visible(text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.safety_visible(text,uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.safety_target(text,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.report_shared_item(uuid,text,uuid,text,boolean,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.report_shared_item(uuid,text,uuid,text,boolean,boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.block_reported_writer(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.block_reported_writer(uuid,boolean) TO authenticated;
REVOKE ALL ON FUNCTION private.check_family_sharing() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.check_shared_label() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.reported_block_state(p_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS (SELECT 1 FROM private.circle_blocks b WHERE b.viewer=auth.uid() AND b.peer=r.reported_author)
 FROM public.community_abuse_reports r WHERE r.id=p_id AND r.reporter_id=auth.uid() AND r.reported_author IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.reported_block_state(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.reported_block_state(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION private.guard_circle_contact() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid; b uuid;
BEGIN
 IF TG_TABLE_NAME='activity_notifications' THEN

   a:=NEW.actor_profile_id; b:=NEW.recipient_profile_id;
 ELSIF TG_TABLE_NAME='encouragements' THEN a:=NEW.from_profile_id; b:=NEW.to_profile_id;
 ELSIF TG_TABLE_NAME='accountability_relationships' THEN
   IF NOT NEW.opt_in THEN RETURN NEW; END IF;
   a:=NEW.profile_id; b:=NEW.partner_profile_id;
 ELSE
   a:=NEW.profile_id;
   SELECT profile_id INTO b FROM public.shared_prayers WHERE id=NEW.shared_prayer_id AND visibility='circle' AND private.is_circle_member(circle_id);
 END IF;
 IF a IS NULL OR b IS NULL OR a=b THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME<>'activity_notifications' AND a IS DISTINCT FROM auth.uid() THEN
   RAISE EXCEPTION 'contact_unavailable' USING ERRCODE='42501';
 END IF;
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'contact_requires_read_committed'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(least(a,b)::text||greatest(a,b)::text,7132));
 IF EXISTS(SELECT 1 FROM private.circle_blocks WHERE (viewer=a AND peer=b) OR (viewer=b AND peer=a)) THEN
   IF TG_TABLE_NAME='activity_notifications' THEN RETURN NULL; END IF;
   RAISE EXCEPTION 'contact_unavailable' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.get_circle_member_summaries(p_circle_id uuid)
 RETURNS TABLE(member_profile_id uuid, member_display_name text, member_role text, member_joined_at timestamp with time zone, is_current_user boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT private.is_circle_member(p_circle_id) THEN
    RAISE EXCEPTION 'not_authorized' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    cm.profile_id,
    coalesce(nullif(btrim(CASE WHEN private.circle_pair_allowed(p.id) THEN p.display_name END), ''), 'SOLAPATH Member'),
    cm.role::text,
    cm.joined_at,
    (cm.profile_id = v_uid)
  FROM public.circle_members cm
  LEFT JOIN public.profiles p ON p.id = cm.profile_id
  WHERE cm.circle_id = p_circle_id
  ORDER BY (cm.role = 'OWNER') DESC, cm.joined_at ASC;
END;
$function$;
CREATE OR REPLACE FUNCTION public.get_family_account_summaries(p_family_profile_id uuid)
 RETURNS TABLE(profile_id uuid, display_name text, family_role text, joined_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT
    m.profile_id,
    coalesce(nullif(btrim(CASE WHEN private.circle_pair_allowed(p.id) THEN p.display_name END), ''), 'SOLAPATH Member')::text AS display_name,
    m.role AS family_role,
    m.joined_at
  FROM public.family_account_memberships AS m
  JOIN public.profiles AS p ON p.id = m.profile_id
  WHERE m.family_profile_id = p_family_profile_id
    AND private.is_family_account_member(p_family_profile_id)
  ORDER BY (m.role = 'OWNER') DESC, m.joined_at ASC, m.profile_id ASC;
$function$;
CREATE OR REPLACE FUNCTION public.push_claim_activity(p_activity_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  n public.activity_notifications%ROWTYPE;
  v_enabled boolean;
  v_allowed boolean;
  v_devices jsonb;
  v_app_language text;
BEGIN
  SELECT * INTO n FROM public.activity_notifications WHERE id = p_activity_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF EXISTS(SELECT 1 FROM private.circle_blocks b WHERE
    (b.viewer=n.recipient_profile_id AND b.peer=n.actor_profile_id) OR
    (b.viewer=n.actor_profile_id AND b.peer=n.recipient_profile_id)) OR
    EXISTS(SELECT 1 FROM private.safety_items s WHERE s.item=n.source_id AND s.hidden) THEN
    RETURN jsonb_build_object('status','suppressed','devices','[]'::jsonb);
  END IF;
  SELECT pp.push_enabled INTO v_enabled
  FROM public.push_preferences pp
  WHERE pp.profile_id = n.recipient_profile_id;
  IF NOT COALESCE(v_enabled, false) THEN
    RETURN jsonb_build_object('status', 'suppressed', 'devices', '[]'::jsonb);
  END IF;

  SELECT CASE WHEN p.app_language = 'es' THEN 'es' ELSE 'en' END
  INTO v_app_language
  FROM public.profiles p
  WHERE p.id = n.recipient_profile_id;
  v_app_language := COALESCE(v_app_language, 'en');

  IF n.family_profile_id IS NOT NULL THEN
    v_allowed := EXISTS (
      SELECT 1 FROM public.family_account_memberships m
      WHERE m.family_profile_id = n.family_profile_id
        AND m.profile_id = n.recipient_profile_id
    );
  ELSIF n.circle_id IS NOT NULL THEN
    v_allowed := EXISTS (
      SELECT 1 FROM public.circle_members c
      WHERE c.circle_id = n.circle_id
        AND c.profile_id = n.recipient_profile_id
    );
  ELSE
    v_allowed := false;
  END IF;
  IF NOT COALESCE(v_allowed, false) THEN
    RETURN jsonb_build_object('status', 'suppressed', 'devices', '[]'::jsonb);
  END IF;

  WITH ins AS (
    INSERT INTO public.push_deliveries (activity_notification_id, push_device_id, status)
    SELECT n.id, pd.id, 'pending'
    FROM public.push_devices pd
    WHERE pd.profile_id = n.recipient_profile_id
      AND pd.enabled
    ON CONFLICT (activity_notification_id, push_device_id) DO NOTHING
    RETURNING id, push_device_id
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'delivery_id', ins.id,
    'token', pd.token,
    'environment', pd.environment
  )), '[]'::jsonb)
  INTO v_devices
  FROM ins
  JOIN public.push_devices pd ON pd.id = ins.push_device_id;

  RETURN jsonb_build_object(
    'status', 'ready',
    'activity_id', n.id,
    'event_type', n.event_type,
    'actor_label', n.actor_label,
    'scope_label', n.scope_label,
    'app_language', v_app_language,
    'devices', v_devices
  );
END;
$function$;

-- Keep one latest affirmative operator check per reviewer. No email or report contents.
CREATE TABLE private.safety_checks (
 operator_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 checked_at timestamptz NOT NULL DEFAULT clock_timestamp());
ALTER TABLE private.safety_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.safety_checks FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.record_safety_check() RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE checked timestamptz;
BEGIN
 PERFORM private.require_safety();
 INSERT INTO private.safety_checks(operator_id) VALUES(auth.uid())
 ON CONFLICT(operator_id) DO UPDATE SET checked_at=clock_timestamp() RETURNING checked_at INTO checked;
 RETURN checked;
END $$;
REVOKE ALL ON FUNCTION public.record_safety_check() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.record_safety_check() TO authenticated;
CREATE OR REPLACE FUNCTION private.community_content_guard()
RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
  n jsonb := pg_catalog.to_jsonb(NEW);
  o jsonb;
  v_mode text := TG_ARGV[0];
  v_fields text[] := pg_catalog.string_to_array(TG_ARGV[1],',');
  v_family uuid; v_target uuid; v_assignment jsonb; v_field text; v_changed boolean := false;
BEGIN
  IF TG_OP='UPDATE' THEN o:=pg_catalog.to_jsonb(OLD); END IF;
  IF v_mode='circle_visibility' AND n->>'visibility'='private' THEN RETURN NEW; END IF;
  IF v_mode='church_sermon' AND n->>'church_id' IS NULL THEN RETURN NEW; END IF;
  IF v_mode='opt_in' AND (n->>'opt_in' IS DISTINCT FROM 'true' OR n->>'partner_profile_id' IS NULL) THEN RETURN NEW; END IF;
  -- Exact neutralization only. A report and operator event for this row and transaction are required.
  IF TG_OP='UPDATE' AND (
     (TG_TABLE_NAME='family_members' AND n->>'nickname' IS NULL AND n-'nickname'-'updated_at'=o-'nickname'-'updated_at') OR
     (TG_TABLE_NAME='family_profiles' AND n->>'family_name'='Family' AND n-'family_name'-'updated_at'=o-'family_name'-'updated_at')
  ) AND EXISTS(
    SELECT 1 FROM private.safety_events e JOIN public.community_abuse_reports r ON e.report_id=r.id
    WHERE e.action IN ('removed','removed_restricted') AND e.operator_id=auth.uid() AND e.xmin::text=pg_current_xact_id()::text
     AND r.item_kind=TG_TABLE_NAME AND r.item_key=OLD.id AND r.post_version=OLD.xmin::text AND r.status='reviewed'
  ) THEN RETURN NEW; END IF;
  IF v_mode IN ('family_profile','family_content','family_prayer_update') THEN
    IF v_mode='family_profile' AND TG_OP='INSERT' THEN
      -- A new owner's private Family is not a cross-user publication.
      IF auth.role() IS DISTINCT FROM 'service_role' AND (auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM (n->>'profile_id')::uuid) THEN
        RAISE EXCEPTION 'moderation_scope_unavailable' USING ERRCODE='42501';
      END IF;
      RETURN NEW;
    END IF;
    IF v_mode='family_profile' THEN v_family:=(n->>'id')::uuid;
    ELSIF v_mode='family_content' THEN v_family:=(n->>'family_profile_id')::uuid;
    ELSE
      SELECT p.family_profile_id INTO v_family FROM public.family_prayers AS p
        WHERE p.id=(n->>'family_prayer_id')::uuid;
    END IF;
    -- BEFORE triggers run before WITH CHECK; never expose a private household's
    -- existence, membership count or content to an unauthorized direct caller.
    IF v_family IS NULL OR (auth.role() IS DISTINCT FROM 'service_role' AND
      NOT EXISTS (SELECT 1 FROM public.family_account_memberships m
        WHERE m.family_profile_id=v_family AND m.profile_id=auth.uid())) THEN
      RAISE EXCEPTION 'moderation_scope_unavailable' USING ERRCODE='42501';
    END IF;
    IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
      RAISE EXCEPTION 'moderation_transaction_requires_read_committed' USING ERRCODE='25000';
    END IF;
    -- Same family advisory-lock domain as historical accept_family_invitation.
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_family::text,1));
    IF auth.role() IS DISTINCT FROM 'service_role' AND
      NOT EXISTS (SELECT 1 FROM public.family_account_memberships m
        WHERE m.family_profile_id=v_family AND m.profile_id=auth.uid()) THEN
      RAISE EXCEPTION 'moderation_scope_unavailable' USING ERRCODE='42501';
    END IF;
    IF (SELECT count(*) FROM public.family_account_memberships m WHERE m.family_profile_id=v_family)<2 THEN RETURN NEW; END IF;
  END IF;
  IF v_mode='display_only' THEN
    IF TG_OP='INSERT' OR n->'display_name' IS DISTINCT FROM o->'display_name' THEN
      PERFORM private.check_community_fields(n,v_fields);
    END IF;
    RETURN NEW;
  END IF;
  IF v_mode='church_study' AND TG_OP='UPDATE' AND o->>'status'='published'
    AND n->>'status' IN ('draft','archived')
    AND n->'title' IS NOT DISTINCT FROM o->'title'
    AND n->'description' IS NOT DISTINCT FROM o->'description' THEN
    RETURN NEW; -- unpublishing a study remains available under a restriction
  END IF;
  IF TG_TABLE_NAME='encouragements' THEN v_target:=(n->>'to_profile_id')::uuid;
  ELSIF v_mode='opt_in' THEN v_target:=(n->>'partner_profile_id')::uuid;
  END IF;
  PERFORM private.assert_community_contributor(v_target);
  -- Existing historical content is not scanned on status-only updates except when
  -- a row is made newly visible. Scope changes must recheck the full projection.
  IF TG_OP='INSERT' THEN v_changed:=true;
  ELSE
    FOREACH v_field IN ARRAY v_fields LOOP
      IF n->v_field IS DISTINCT FROM o->v_field THEN v_changed:=true; END IF;
    END LOOP;
    IF v_mode='circle_visibility' AND (n->'visibility' IS DISTINCT FROM o->'visibility' OR n->'circle_id' IS DISTINCT FROM o->'circle_id') THEN v_changed:=true; END IF;
    IF v_mode='church_sermon' AND n->'church_id' IS DISTINCT FROM o->'church_id' THEN v_changed:=true; END IF;
    IF v_mode='opt_in' AND (n->'opt_in' IS DISTINCT FROM o->'opt_in' OR n->'partner_profile_id' IS DISTINCT FROM o->'partner_profile_id' OR n->'circle_id' IS DISTINCT FROM o->'circle_id') THEN v_changed:=true; END IF;
    IF v_mode='family_content' AND n->'family_profile_id' IS DISTINCT FROM o->'family_profile_id' THEN v_changed:=true; END IF;
    IF v_mode='family_prayer_update' AND n->'family_prayer_id' IS DISTINCT FROM o->'family_prayer_id' THEN v_changed:=true; END IF;
    -- Guard all changes of parent/audience scope, including direct API edits.
    IF n->'circle_id' IS DISTINCT FROM o->'circle_id' OR n->'church_id' IS DISTINCT FROM o->'church_id'
       OR n->'group_id' IS DISTINCT FROM o->'group_id' OR n->'church_study_id' IS DISTINCT FROM o->'church_study_id'
       OR n->'to_profile_id' IS DISTINCT FROM o->'to_profile_id' THEN v_changed:=true; END IF;
  END IF;
  IF v_mode='church_study' AND n->>'status'='published' AND (TG_OP='INSERT' OR o->>'status' IS DISTINCT FROM 'published') THEN
    IF auth.role() IS DISTINCT FROM 'service_role' AND
      public.is_verified_church_publisher((n->>'church_id')::uuid) IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'moderation_scope_unavailable' USING ERRCODE='42501';
    END IF;
    v_changed:=true;
    FOR v_assignment IN SELECT pg_catalog.to_jsonb(a) FROM public.church_study_assignments a WHERE a.church_study_id=(n->>'id')::uuid LOOP
      PERFORM private.check_community_fields(v_assignment,ARRAY['week_label','passage_reference','reading_objective','discussion_questions','prayer_focus']);
    END LOOP;
  END IF;
  IF v_changed THEN PERFORM private.check_community_fields(n,v_fields); END IF;
  RETURN NEW;
END;
$fn$;

-- An account can block directly from an accessible item without creating a report.
ALTER TABLE private.circle_blocks ADD COLUMN reference uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
 ADD COLUMN blocked_at timestamptz NOT NULL DEFAULT clock_timestamp();
CREATE FUNCTION public.block_shared_writer(p_kind text,p_item uuid) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); other_id uuid; ref uuid;
BEGIN
 IF me IS NULL OR p_kind IS NULL OR p_item IS NULL THEN RAISE EXCEPTION 'member_unavailable';END IF;
 SELECT writer INTO other_id FROM private.safety_target(p_kind,p_item,me);
 IF other_id IS NULL OR other_id=me OR NOT private.circle_pair_allowed(other_id) THEN RAISE EXCEPTION 'member_unavailable';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(least(me,other_id)::text||greatest(me,other_id)::text,7132));
 IF NOT EXISTS(SELECT 1 FROM private.safety_target(p_kind,p_item,me) WHERE writer=other_id) THEN RAISE EXCEPTION 'member_unavailable';END IF;
 INSERT INTO private.circle_blocks(viewer,peer) VALUES(me,other_id) ON CONFLICT(viewer,peer) DO NOTHING;
 SELECT reference INTO ref FROM private.circle_blocks WHERE viewer=me AND peer=other_id;
 RETURN ref;
END $$;
CREATE FUNCTION public.list_personal_blocks() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('reference',reference,'blocked_at',blocked_at) ORDER BY blocked_at DESC),'[]'::jsonb)
 FROM private.circle_blocks WHERE viewer=auth.uid()
$$;
CREATE FUNCTION public.clear_personal_block(p_reference uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid(); other_id uuid;
BEGIN
 SELECT peer INTO other_id FROM private.circle_blocks WHERE viewer=me AND reference=p_reference;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(least(me,other_id)::text||greatest(me,other_id)::text,7132));
 DELETE FROM private.circle_blocks WHERE viewer=me AND reference=p_reference;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.block_shared_writer(text,uuid),public.list_personal_blocks(),public.clear_personal_block(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.block_shared_writer(text,uuid),public.list_personal_blocks(),public.clear_personal_block(uuid) TO authenticated;
COMMIT;
