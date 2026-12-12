-- STAGING V2 ONLY; submit through the transactional migration runner.
-- This adds indexes only. No permissions, policies, records or controls change.
SET LOCAL search_path = public, extensions, pg_temp;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '45s';
LOCK TABLE auth.users, auth.sessions, public.profiles, public.family_profiles,
  billing_candidate.purchase_binding_config, billing_candidate.grace_config,
  billing_candidate.feature_enforcement_config IN SHARE MODE;
DO $pre$
DECLARE t text; populated boolean;
BEGIN
  IF current_user <> 'postgres'
    OR current_setting('solapath.staging_project',true) IS DISTINCT FROM 'axlfbhiedcrefyffmfvs'
    OR current_setting('solapath.staging_purpose',true) IS DISTINCT FROM 'a17-export-indexes-v1'
    OR EXISTS (SELECT FROM auth.users) OR EXISTS (SELECT FROM auth.sessions)
    OR EXISTS (SELECT FROM public.profiles) OR EXISTS (SELECT FROM public.family_profiles)
    OR billing_candidate.release_enabled() IS DISTINCT FROM false
    OR (SELECT count(*) FROM billing_candidate.purchase_binding_config WHERE singleton AND NOT enabled) <> 1
    OR (SELECT count(*) FROM billing_candidate.grace_config WHERE singleton AND NOT enabled) <> 1
    OR (SELECT count(*) FROM billing_candidate.feature_enforcement_config WHERE singleton AND NOT enabled) <> 1
    OR to_regprocedure('private.staging_export_actor()') IS NULL
    THEN RAISE EXCEPTION 'a17_index_staging_preflight_failed'; END IF;
  FOREACH t IN ARRAY ARRAY['ask_messages','church_profiles','reach_conversations','sermon_notes','sermons','walk_reflections','walks'] LOOP
    EXECUTE format('LOCK TABLE public.%I IN SHARE MODE',t);
    EXECUTE format('SELECT EXISTS(SELECT FROM public.%I)',t) INTO populated;
    IF populated OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass('public.'||t))
      THEN RAISE EXCEPTION 'a17_index_requires_empty_rls_tables'; END IF;
  END LOOP;
END $pre$;

CREATE INDEX a17_ask_messages_parent ON public.ask_messages(conversation_id,user_id);
CREATE INDEX a17_church_profiles_canonical ON public.church_profiles(canonical_church_id);
CREATE INDEX a17_church_profiles_owner ON public.church_profiles(user_id);
CREATE INDEX a17_reach_conversations_parent ON public.reach_conversations(reach_person_id,user_id);
CREATE INDEX a17_sermon_notes_sermon ON public.sermon_notes(sermon_id);
CREATE INDEX a17_sermons_church ON public.sermons(church_id);
CREATE INDEX a17_sermons_owner ON public.sermons(user_id);
CREATE INDEX a17_walk_reflections_parent ON public.walk_reflections(walk_id,user_id);
CREATE INDEX a17_walks_owner ON public.walks(user_id);

DO $post$
BEGIN
  IF EXISTS (SELECT FROM pg_constraint f JOIN pg_class c ON c.oid=f.conrelid
    WHERE f.contype='f' AND c.relnamespace='public'::regnamespace
      AND c.relname=ANY(ARRAY['memories','prayers','walk_reflections','ask_conversations',
        'ask_messages','family_prayers','reach_people','reach_conversations','sermon_notes',
        'legacy_events','legacy_life_seasons','legacy_letters','legacy_milestones',
        'legacy_testimony','legacy_scripture_refs','legacy_year_reviews','walks','church_profiles','sermons'])
      AND NOT EXISTS (SELECT FROM pg_index i WHERE i.indrelid=c.oid AND i.indisvalid
        AND i.indpred IS NULL AND (i.indkey::int2[])[0:cardinality(f.conkey)-1] @> f.conkey))
    THEN RAISE EXCEPTION 'a17_unindexed_foreign_key'; END IF;
END $post$;
