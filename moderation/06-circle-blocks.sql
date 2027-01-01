-- Isolated Test 11 proposal only. No change to membership, ownership or private records.
BEGIN;
CREATE TABLE private.circle_blocks (
  viewer uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  peer uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  PRIMARY KEY(viewer,peer), CHECK (viewer<>peer)
);
CREATE INDEX circle_blocks_reverse ON private.circle_blocks(peer,viewer);
ALTER TABLE private.circle_blocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.circle_blocks FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.my_circle_blocks() RETURNS SETOF uuid LANGUAGE sql STABLE
 SECURITY DEFINER SET search_path='' AS $$
 SELECT peer FROM private.circle_blocks WHERE viewer=auth.uid()
$$;
CREATE FUNCTION public.set_circle_block(p_peer uuid,p_block boolean) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE me uuid:=auth.uid();
BEGIN
 IF me IS NULL OR me=p_peer OR p_peer IS NULL OR p_block IS NULL THEN
   RAISE EXCEPTION 'invalid_member' USING ERRCODE='22023';
 END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(least(me,p_peer)::text||greatest(me,p_peer)::text,7132));
 IF p_block THEN
   IF NOT EXISTS (SELECT 1 FROM public.circle_members a JOIN public.circle_members b USING(circle_id)
      WHERE a.profile_id=me AND b.profile_id=p_peer) THEN
     RAISE EXCEPTION 'member_unavailable' USING ERRCODE='42501';
   END IF;
   INSERT INTO private.circle_blocks VALUES(me,p_peer) ON CONFLICT DO NOTHING;
 ELSE
   DELETE FROM private.circle_blocks WHERE viewer=me AND peer=p_peer;
 END IF;
 RETURN p_block;
END $$;
REVOKE ALL ON FUNCTION public.my_circle_blocks(),public.set_circle_block(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.my_circle_blocks(),public.set_circle_block(uuid,boolean) TO authenticated;

-- Check either direction, always with the caller as one endpoint. No visibility grant.
CREATE FUNCTION private.circle_pair_allowed(peer_id uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT NOT EXISTS(SELECT 1 FROM private.circle_blocks b
 WHERE (b.viewer=auth.uid() AND b.peer=peer_id) OR (b.viewer=peer_id AND b.peer=auth.uid()))
$$;
REVOKE ALL ON FUNCTION private.circle_pair_allowed(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.circle_pair_allowed(uuid) TO authenticated;
CREATE POLICY block_prayers ON public.shared_prayers AS RESTRICTIVE FOR SELECT TO authenticated USING (private.circle_pair_allowed(profile_id));
CREATE POLICY block_reflections ON public.shared_reflections AS RESTRICTIVE FOR SELECT TO authenticated USING (private.circle_pair_allowed(profile_id));
CREATE POLICY block_check_ins ON public.circle_check_ins AS RESTRICTIVE FOR SELECT TO authenticated USING (private.circle_pair_allowed(profile_id));
CREATE POLICY block_sermons ON public.circle_sermon_discussions AS RESTRICTIVE FOR SELECT TO authenticated USING (private.circle_pair_allowed(created_by_profile_id));
CREATE POLICY block_studies ON public.shared_scripture_studies AS RESTRICTIVE FOR SELECT TO authenticated USING (private.circle_pair_allowed(assigned_by_profile_id));
CREATE POLICY block_encouragements ON public.encouragements AS RESTRICTIVE FOR SELECT TO authenticated USING (private.circle_pair_allowed(from_profile_id) AND private.circle_pair_allowed(to_profile_id));
CREATE POLICY block_circle_activity ON public.activity_notifications AS RESTRICTIVE FOR SELECT TO authenticated USING (circle_id IS NULL OR private.circle_pair_allowed(actor_profile_id));
CREATE POLICY block_ack ON public.prayer_acknowledgements AS RESTRICTIVE FOR SELECT TO authenticated USING (private.circle_pair_allowed(profile_id));
CREATE OR REPLACE FUNCTION public.get_prayer_acknowledgement_counts(p_prayer_ids uuid[])
RETURNS TABLE(shared_prayer_id uuid,ack_count bigint) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT pa.shared_prayer_id,count(*) FROM public.prayer_acknowledgements pa JOIN public.shared_prayers sp ON sp.id=pa.shared_prayer_id
 WHERE pa.shared_prayer_id=ANY(p_prayer_ids) AND private.circle_pair_allowed(sp.profile_id) AND private.circle_pair_allowed(pa.profile_id)
 AND (sp.profile_id=auth.uid() OR (sp.visibility='circle' AND sp.circle_id IS NOT NULL AND private.is_circle_member(sp.circle_id)))
 GROUP BY pa.shared_prayer_id
$$;

CREATE FUNCTION private.guard_circle_contact() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid; b uuid;
BEGIN
 IF TG_TABLE_NAME='activity_notifications' THEN
   IF NEW.circle_id IS NULL THEN RETURN NEW; END IF;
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
REVOKE ALL ON FUNCTION private.guard_circle_contact() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER guard_contact BEFORE INSERT OR UPDATE ON public.encouragements FOR EACH ROW EXECUTE FUNCTION private.guard_circle_contact();
CREATE TRIGGER guard_contact BEFORE INSERT OR UPDATE ON public.accountability_relationships FOR EACH ROW EXECUTE FUNCTION private.guard_circle_contact();
CREATE TRIGGER guard_contact BEFORE INSERT OR UPDATE ON public.prayer_acknowledgements FOR EACH ROW EXECUTE FUNCTION private.guard_circle_contact();
CREATE TRIGGER guard_contact BEFORE INSERT ON public.activity_notifications FOR EACH ROW EXECUTE FUNCTION private.guard_circle_contact();
COMMIT;
