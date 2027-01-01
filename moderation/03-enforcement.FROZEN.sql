-- REVIEW ONLY; do NOT apply to a connected project.
-- Requires full exact migration chain, isolated native PostgreSQL tests and operational approval.
BEGIN;
CREATE TABLE private.community_service_restrictions (
  profile_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  restricted boolean NOT NULL,
  reason_code text NOT NULL CHECK (reason_code IN ('abuse','threat','harassment','sexual_abuse','spam','cleared')),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  CHECK ((restricted AND reason_code <> 'cleared') OR (NOT restricted AND reason_code = 'cleared'))
);
ALTER TABLE private.community_service_restrictions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.community_service_restrictions FROM PUBLIC, anon, authenticated, service_role;

-- For an already-authorized server moderator only. The same transaction lock is used
-- by user write guards. Do not expose this RPC to the client or pass credentials.
CREATE FUNCTION public.set_community_service_restriction(p_profile_id uuid, p_restricted boolean, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_time timestamptz;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'moderator_authorization_required' USING ERRCODE = '42501';
  END IF;
  IF p_profile_id IS NULL OR p_restricted IS NULL OR p_reason IS NULL
     OR (p_restricted AND p_reason NOT IN ('abuse','threat','harassment','sexual_abuse','spam'))
     OR (NOT p_restricted AND p_reason <> 'cleared') THEN
    RAISE EXCEPTION 'invalid_moderation_decision' USING ERRCODE = '22023';
  END IF;
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'moderation_transaction_requires_read_committed' USING ERRCODE = '25000';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_profile_id::text, 836052));
  INSERT INTO private.community_service_restrictions(profile_id, restricted, reason_code)
  VALUES (p_profile_id, p_restricted, p_reason)
  ON CONFLICT (profile_id) DO UPDATE
    SET restricted = EXCLUDED.restricted, reason_code = EXCLUDED.reason_code,
        updated_at = pg_catalog.clock_timestamp()
  RETURNING updated_at INTO v_time;
  RETURN pg_catalog.jsonb_build_object('profile_id',p_profile_id,'restricted',p_restricted,'updated_at',v_time);
END;
$fn$;
REVOKE ALL ON FUNCTION public.set_community_service_restriction(uuid,boolean,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_community_service_restriction(uuid,boolean,text) TO service_role;

-- Self-only status for existing authenticated Edge handlers. No target parameter.
-- Fresh requests are refused when the ledger says restricted, even with a stale JWT.
CREATE FUNCTION public.community_access_allowed()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT auth.uid() IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM private.community_service_restrictions r
      WHERE r.profile_id=auth.uid() AND r.restricted
  );
$fn$;
REVOKE ALL ON FUNCTION public.community_access_allowed() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.community_access_allowed() TO authenticated;

-- Shared contribution guard. Trigger execution also covers SECURITY DEFINER RPC writes.
-- Under READ COMMITTED this VOLATILE helper reads restriction state AFTER acquiring the lock.
-- Other transaction isolation modes fail closed rather than relying on a stale snapshot.
-- Untrusted caller cannot infer another account's restriction by probing a BEFORE trigger.
-- Target checks apply only to the actor itself or a trusted service-role operation.
CREATE FUNCTION private.assert_community_contributor(p_target uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_uid uuid := auth.uid(); v_id uuid;
BEGIN
  IF v_uid IS NULL AND auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501';
  END IF;
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'moderation_transaction_requires_read_committed' USING ERRCODE = '25000';
  END IF;
  FOR v_id IN
    SELECT DISTINCT i.id FROM pg_catalog.unnest(ARRAY[v_uid,
      CASE WHEN auth.role()='service_role' OR p_target=v_uid THEN p_target ELSE NULL END]) AS i(id)
    WHERE i.id IS NOT NULL ORDER BY i.id
  LOOP
    PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_id::text, 836052));
    IF EXISTS (SELECT 1 FROM private.community_service_restrictions AS r WHERE r.profile_id=v_id AND r.restricted) THEN
      RAISE EXCEPTION 'community_access_restricted' USING ERRCODE = '42501';
    END IF;
  END LOOP;
END;
$fn$;
REVOKE ALL ON FUNCTION private.assert_community_contributor(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- Deterministic first-line filter: explicit targeted harassment/threat/solicitation
-- phrases, not a language/AI classifier. No content is persisted or sent externally.
-- The rule set is deliberately reviewable and conservative about Biblical quotation.
-- It is not a comprehensive filter and is not enough to qualify App Review untested.
CREATE FUNCTION private.community_objectionable_text(p_text text)
RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $fn$
DECLARE v text;
BEGIN
  IF p_text IS NULL THEN RETURN false; END IF;
  -- Strip common zero-width/control marks, fold accents and punctuation.
  v := ' ' || pg_catalog.regexp_replace(
    pg_catalog.translate(pg_catalog.lower(pg_catalog.translate(p_text,U&'\200B\200C\200D\FEFF\00AD','')),
      'áéíóúüñ','aeiouun'),
    '[^[:alnum:]]+',' ','g') || ' ';
  RETURN v ~ '( i (will|am going to) (hurt|kill) you | i want to hurt you | you should (kill yourself|die) | go kill yourself | send me (your )?(nudes|naked pictures) | send (me )?explicit photos of yourself | te voy a (matar|lastimar) | voy a (matarte|lastimarte) | deberias (matarte|morir) | matate | mandame fotos (desnudas|intimas) | enviame fotos (desnudas|intimas) )';
END;
$fn$;
REVOKE ALL ON FUNCTION private.community_objectionable_text(text) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION private.check_community_fields(p_record jsonb,p_fields text[])
RETURNS void
LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $fn$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY p_fields LOOP
    -- Schema checked again at runtime, so schema drift cannot silently omit a field.
    IF NOT (p_record ? f) THEN
      RAISE EXCEPTION 'moderation_schema_mismatch' USING ERRCODE = '55000';
    END IF;
    IF private.community_objectionable_text(p_record->>f) THEN
      RAISE EXCEPTION 'community_content_not_posted' USING ERRCODE = '22023';
    END IF;
  END LOOP;
END;
$fn$;
REVOKE ALL ON FUNCTION private.check_community_fields(jsonb,text[]) FROM PUBLIC, anon, authenticated, service_role;

-- Scope only explicit shared content. Do not filter private Circle notes or standalone
-- sermons. One-adult Family content stays private. Existing private-to-shared Family
-- invitation history needs separate admission; this guard covers subsequent writes.
CREATE FUNCTION private.community_content_guard()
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
REVOKE ALL ON FUNCTION private.community_content_guard() FROM PUBLIC, anon, authenticated, service_role;

-- Positive interaction/membership writes only. Deletes, declines, revocations, owner
-- leave/removal, private records and account deletion are not denied by these guards.
CREATE FUNCTION private.community_interaction_guard()
RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE n jsonb:=pg_catalog.to_jsonb(NEW); o jsonb; v_mode text:=TG_ARGV[0]; v_target uuid;
BEGIN
  IF TG_OP='UPDATE' THEN o:=pg_catalog.to_jsonb(OLD); END IF;
  IF v_mode='member_insert' THEN v_target:=(n->>'profile_id')::uuid;
  ELSIF v_mode='church_membership' THEN
    IF TG_OP='UPDATE' AND NOT (
        (n->>'membership_status'='member' AND o->>'membership_status' IS DISTINCT FROM 'member')
        OR (n->>'verified_church_role' IS NOT NULL AND n->'verified_church_role' IS DISTINCT FROM o->'verified_church_role')
        OR n->'profile_id' IS DISTINCT FROM o->'profile_id'
        OR n->'church_id' IS DISTINCT FROM o->'church_id'
      ) THEN RETURN NEW; END IF;
    v_target:=(n->>'profile_id')::uuid;
  ELSIF v_mode='invite_rotate' THEN
    IF TG_OP='UPDATE' AND n->'invite_code' IS NOT DISTINCT FROM o->'invite_code' THEN RETURN NEW; END IF;
  ELSIF v_mode='shared_ack' THEN
    IF NOT EXISTS (SELECT 1 FROM public.shared_prayers p
      WHERE p.id=(n->>'shared_prayer_id')::uuid AND p.visibility='circle'
      AND (auth.role()='service_role' OR p.profile_id=auth.uid() OR private.is_circle_member(p.circle_id))) THEN
      RETURN NEW;
    END IF;
  ELSIF v_mode<>'actor_insert' THEN
    RAISE EXCEPTION 'moderation_scope_unknown' USING ERRCODE='55000';
  END IF;
  PERFORM private.assert_community_contributor(v_target);
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION private.community_interaction_guard() FROM PUBLIC, anon, authenticated, service_role;

-- Exact schema drift preflight; missing relations/columns abort the complete transaction.
DO $guard$
DECLARE r record; f text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('public','circles',ARRAY['circle_type','description','name']),
    ('public','shared_prayers',ARRAY['circle_id','description','related_scripture','title','visibility']),
    ('public','shared_reflections',ARRAY['body','circle_id','visibility']),
    ('public','circle_check_ins',ARRAY['circle_id','note','state','visibility']),
    ('public','shared_scripture_studies',ARRAY['apply_prompt','circle_id','discuss_prompt','go_deeper_prompt','observe_prompt','passage_reference','prayer_prompt','reading_objective','understand_prompt']),
    ('public','encouragements',ARRAY['action_type','circle_id','message','scripture_reference','to_profile_id']),
    ('public','circle_sermon_discussions',ARRAY['circle_id','discussion_body','scripture_references','sermon_title']),
    ('public','accountability_relationships',ARRAY['areas','circle_id','opt_in','partner_profile_id']),
    ('public','church_profiles',ARRAY['city','name','website']),
    ('public','church_prayer_items',ARRAY['category','description','title']),
    ('public','church_studies',ARRAY['church_id','description','id','status','title']),
    ('public','church_study_assignments',ARRAY['church_study_id','discussion_questions','passage_reference','prayer_focus','reading_objective','week_label']),
    ('public','church_groups',ARRAY['description','meeting_day','name']),
    ('public','group_discussions',ARRAY['body','group_id','topic']),
    ('public','sermons',ARRAY['church_id','passage','series','speaker','title']),
    ('public','profiles',ARRAY['display_name']),
    ('public','family_profiles',ARRAY['current_study','family_name','id','profile_id']),
    ('public','family_sermon_discussions',ARRAY['discussion_body','discussion_question','family_profile_id','main_point','scripture_references','sermon_title']),
    ('public','family_prayers',ARRAY['description','family_profile_id','related_scripture','title']),
    ('public','family_prayer_updates',ARRAY['body','family_prayer_id']),
    ('public','family_walks',ARRAY['age_questions','application','biblical_context','common_misunderstanding','family_profile_id','main_truth','one_thing_to_emphasize','parent_prep','passage_reference','prayer_guide','reading_instruction','reformed_foundation','topic','words_children_may_ask']),
    ('public','family_members',ARRAY['current_topics','family_profile_id','learning_preferences','nickname','relationship']),
    ('public','family_journey_progress',ARRAY['family_profile_id','lesson_title','pathway']),
    ('public','circle_members',ARRAY['profile_id']),
    ('public','family_account_memberships',ARRAY['profile_id']),
    ('public','church_group_memberships',ARRAY['profile_id']),
    ('public','church_memberships',ARRAY['church_id','membership_status','profile_id','verified_church_role']),
    ('public','circle_invitations',ARRAY['invited_by_profile_id']),
    ('public','family_invitations',ARRAY['created_by_profile_id']),
    ('private','church_member_invitations',ARRAY['invited_by']),
    ('public','prayer_acknowledgements',ARRAY['shared_prayer_id']),
    ('private','church_group_invites',ARRAY['group_id','invite_code'])
  ) AS expected(sch,tbl,cols) LOOP
    IF pg_catalog.to_regclass(pg_catalog.format('%I.%I',r.sch,r.tbl)) IS NULL THEN
      RAISE EXCEPTION 'moderation_schema_missing_bounded_relation: %.%',r.sch,r.tbl;
    END IF;
    FOREACH f IN ARRAY r.cols LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a
        WHERE a.attrelid=pg_catalog.to_regclass(pg_catalog.format('%I.%I',r.sch,r.tbl))
          AND a.attname=f AND a.attnum>0 AND NOT a.attisdropped) THEN
        RAISE EXCEPTION 'moderation_schema_missing_bounded_column: %.%.%',r.sch,r.tbl,f;
      END IF;
    END LOOP;
  END LOOP;
END;
$guard$;
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.circles FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('shared','name,description,circle_type');
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.shared_prayers FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('circle_visibility','title,description,related_scripture');
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.shared_reflections FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('circle_visibility','body');
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.circle_check_ins FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('circle_visibility','state,note');
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.shared_scripture_studies FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('shared','passage_reference,reading_objective,observe_prompt,understand_prompt,discuss_prompt,apply_prompt,prayer_prompt,go_deeper_prompt');
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.encouragements FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('shared','action_type,message,scripture_reference');
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.circle_sermon_discussions FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('shared','sermon_title,discussion_body,scripture_references');
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.accountability_relationships FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('opt_in','areas');
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.church_profiles FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('shared','name,city,website');
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.church_prayer_items FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('shared','title,description,category');
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.church_studies FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('church_study','title,description');
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.church_study_assignments FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('shared','week_label,passage_reference,reading_objective,discussion_questions,prayer_focus');
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.church_groups FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('shared','name,description,meeting_day');
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.group_discussions FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('shared','topic,body');
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.sermons FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('church_sermon','title,speaker,passage,series');
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('display_only','display_name');
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.family_profiles FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('family_profile','family_name,current_study');
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.family_sermon_discussions FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('family_content','sermon_title,main_point,scripture_references,discussion_question,discussion_body');
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.family_prayers FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('family_content','title,description,related_scripture');
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.family_prayer_updates FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('family_prayer_update','body');
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.family_walks FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('family_content','topic,passage_reference,reading_instruction,parent_prep,main_truth,biblical_context,reformed_foundation,words_children_may_ask,common_misunderstanding,one_thing_to_emphasize,age_questions,application,prayer_guide');
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.family_members FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('family_content','nickname,relationship,learning_preferences,current_topics');
CREATE TRIGGER solapath_community_content_guard BEFORE INSERT OR UPDATE ON public.family_journey_progress FOR EACH ROW EXECUTE FUNCTION private.community_content_guard('family_content','lesson_title,pathway');
CREATE TRIGGER solapath_community_interaction_guard BEFORE INSERT ON public.circle_members FOR EACH ROW EXECUTE FUNCTION private.community_interaction_guard('member_insert');
CREATE TRIGGER solapath_community_interaction_guard BEFORE INSERT ON public.family_account_memberships FOR EACH ROW EXECUTE FUNCTION private.community_interaction_guard('member_insert');
CREATE TRIGGER solapath_community_interaction_guard BEFORE INSERT ON public.church_group_memberships FOR EACH ROW EXECUTE FUNCTION private.community_interaction_guard('member_insert');
CREATE TRIGGER solapath_community_interaction_guard BEFORE INSERT OR UPDATE ON public.church_memberships FOR EACH ROW EXECUTE FUNCTION private.community_interaction_guard('church_membership');
CREATE TRIGGER solapath_community_interaction_guard BEFORE INSERT ON public.circle_invitations FOR EACH ROW EXECUTE FUNCTION private.community_interaction_guard('actor_insert');
CREATE TRIGGER solapath_community_interaction_guard BEFORE INSERT ON public.family_invitations FOR EACH ROW EXECUTE FUNCTION private.community_interaction_guard('actor_insert');
CREATE TRIGGER solapath_community_interaction_guard BEFORE INSERT ON private.church_member_invitations FOR EACH ROW EXECUTE FUNCTION private.community_interaction_guard('actor_insert');
CREATE TRIGGER solapath_community_interaction_guard BEFORE INSERT ON public.prayer_acknowledgements FOR EACH ROW EXECUTE FUNCTION private.community_interaction_guard('shared_ack');
CREATE TRIGGER solapath_community_interaction_guard BEFORE INSERT OR UPDATE ON private.church_group_invites FOR EACH ROW EXECUTE FUNCTION private.community_interaction_guard('invite_rotate');
COMMIT;
