-- A-17 read-only STAGING candidate; never an application production migration.
-- Existing table policies and all release controls remain unchanged.
CREATE FUNCTION private.staging_export_actor() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT private.billing_require_active_actor()
$$;
REVOKE ALL ON FUNCTION private.staging_export_actor() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.staging_export_actor() TO authenticated;

ALTER TABLE public.legacy_events ADD CONSTRAINT a17_legacy_events_profile_fk FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
ALTER TABLE public.legacy_letters ADD CONSTRAINT a17_legacy_letters_profile_fk FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
ALTER TABLE public.legacy_life_seasons ADD CONSTRAINT a17_legacy_life_seasons_profile_fk FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
ALTER TABLE public.legacy_milestones ADD CONSTRAINT a17_legacy_milestones_profile_fk FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
ALTER TABLE public.legacy_scripture_refs ADD CONSTRAINT a17_legacy_scripture_refs_profile_fk FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
ALTER TABLE public.legacy_testimony ADD CONSTRAINT a17_legacy_testimony_profile_fk FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
ALTER TABLE public.legacy_year_reviews ADD CONSTRAINT a17_legacy_year_reviews_profile_fk FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
ALTER TABLE public.sermon_notes ADD CONSTRAINT a17_sermon_notes_profile_fk FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
ALTER TABLE public.walks ADD CONSTRAINT a17_walks_id_owner UNIQUE (id,user_id);
ALTER TABLE public.walk_reflections ADD CONSTRAINT a17_walk_reflections_parent_owner FOREIGN KEY (walk_id,user_id) REFERENCES public.walks(id,user_id) ON DELETE CASCADE;
ALTER TABLE public.ask_conversations ADD CONSTRAINT a17_ask_conversations_id_owner UNIQUE (id,user_id);
ALTER TABLE public.ask_messages ADD CONSTRAINT a17_ask_messages_parent_owner FOREIGN KEY (conversation_id,user_id) REFERENCES public.ask_conversations(id,user_id) ON DELETE CASCADE;
ALTER TABLE public.reach_people ADD CONSTRAINT a17_reach_people_id_owner UNIQUE (id,user_id);
ALTER TABLE public.reach_conversations ADD CONSTRAINT a17_reach_conversations_parent_owner FOREIGN KEY (reach_person_id,user_id) REFERENCES public.reach_people(id,user_id) ON DELETE CASCADE;

-- Personal ownership checks use only the verified active actor, never user metadata.
CREATE INDEX a17_memories_owner_id ON public.memories (user_id,id);
CREATE POLICY a17_select_memories ON public.memories FOR SELECT TO authenticated USING (user_id = (SELECT private.staging_export_actor()));
CREATE INDEX a17_prayers_owner_id ON public.prayers (user_id,id);
CREATE POLICY a17_select_prayers ON public.prayers FOR SELECT TO authenticated USING (user_id = (SELECT private.staging_export_actor()));
CREATE INDEX a17_walk_reflections_owner_id ON public.walk_reflections (user_id,id);
CREATE POLICY a17_select_walk_reflections ON public.walk_reflections FOR SELECT TO authenticated USING (user_id = (SELECT private.staging_export_actor()));
CREATE INDEX a17_ask_conversations_owner_id ON public.ask_conversations (user_id,id);
CREATE POLICY a17_select_ask_conversations ON public.ask_conversations FOR SELECT TO authenticated USING (user_id = (SELECT private.staging_export_actor()));
CREATE INDEX a17_ask_messages_owner_id ON public.ask_messages (user_id,id);
CREATE POLICY a17_select_ask_messages ON public.ask_messages FOR SELECT TO authenticated USING (user_id = (SELECT private.staging_export_actor()));
CREATE INDEX a17_family_prayers_owner_id ON public.family_prayers (family_profile_id,id);
CREATE POLICY a17_select_family_prayers ON public.family_prayers FOR SELECT TO authenticated USING ((SELECT private.staging_export_actor()) IS NOT NULL AND private.is_family_account_member(family_profile_id));
CREATE INDEX a17_reach_people_owner_id ON public.reach_people (user_id,id);
CREATE POLICY a17_select_reach_people ON public.reach_people FOR SELECT TO authenticated USING (user_id = (SELECT private.staging_export_actor()));
CREATE INDEX a17_reach_conversations_owner_id ON public.reach_conversations (user_id,id);
CREATE POLICY a17_select_reach_conversations ON public.reach_conversations FOR SELECT TO authenticated USING (user_id = (SELECT private.staging_export_actor()));
CREATE INDEX a17_sermon_notes_owner_id ON public.sermon_notes (profile_id,id);
CREATE POLICY a17_select_sermon_notes ON public.sermon_notes FOR SELECT TO authenticated USING (profile_id = (SELECT private.staging_export_actor()));
CREATE INDEX a17_legacy_events_owner_id ON public.legacy_events (profile_id,id);
CREATE POLICY a17_select_legacy_events ON public.legacy_events FOR SELECT TO authenticated USING (profile_id = (SELECT private.staging_export_actor()));
CREATE INDEX a17_legacy_life_seasons_owner_id ON public.legacy_life_seasons (profile_id,id);
CREATE POLICY a17_select_legacy_life_seasons ON public.legacy_life_seasons FOR SELECT TO authenticated USING (profile_id = (SELECT private.staging_export_actor()));
CREATE INDEX a17_legacy_letters_owner_id ON public.legacy_letters (profile_id,id);
CREATE POLICY a17_select_legacy_letters ON public.legacy_letters FOR SELECT TO authenticated USING (profile_id = (SELECT private.staging_export_actor()));
CREATE INDEX a17_legacy_milestones_owner_id ON public.legacy_milestones (profile_id,id);
CREATE POLICY a17_select_legacy_milestones ON public.legacy_milestones FOR SELECT TO authenticated USING (profile_id = (SELECT private.staging_export_actor()));
CREATE INDEX a17_legacy_testimony_owner_id ON public.legacy_testimony (profile_id,id);
CREATE POLICY a17_select_legacy_testimony ON public.legacy_testimony FOR SELECT TO authenticated USING (profile_id = (SELECT private.staging_export_actor()));
CREATE INDEX a17_legacy_scripture_refs_owner_id ON public.legacy_scripture_refs (profile_id,id);
CREATE POLICY a17_select_legacy_scripture_refs ON public.legacy_scripture_refs FOR SELECT TO authenticated USING (profile_id = (SELECT private.staging_export_actor()));
CREATE INDEX a17_legacy_year_reviews_owner_id ON public.legacy_year_reviews (profile_id,id);
CREATE POLICY a17_select_legacy_year_reviews ON public.legacy_year_reviews FOR SELECT TO authenticated USING (profile_id = (SELECT private.staging_export_actor()));

GRANT SELECT ON TABLE public.memories, public.prayers, public.walk_reflections, public.ask_conversations, public.ask_messages, public.family_prayers, public.reach_people, public.reach_conversations, public.sermon_notes, public.legacy_events, public.legacy_life_seasons, public.legacy_letters, public.legacy_milestones, public.legacy_testimony, public.legacy_scripture_refs, public.legacy_year_reviews TO authenticated;
