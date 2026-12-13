-- Offline dependency adapter: chunks require exactly one library-source parent.
CREATE TABLE contributor_candidate.source_parents (
 child_relation text NOT NULL CHECK(child_relation='source_chunks'),
 child_id uuid NOT NULL,
 parent_relation text NOT NULL CHECK(parent_relation='library_sources'),
 parent_id uuid NOT NULL,
 PRIMARY KEY(child_relation,child_id),
 FOREIGN KEY(child_relation,child_id) REFERENCES contributor_candidate.source_records(relation,id),
 FOREIGN KEY(parent_relation,parent_id) REFERENCES contributor_candidate.source_records(relation,id)
);
REVOKE ALL ON contributor_candidate.source_parents FROM PUBLIC,authenticated;

CREATE FUNCTION contributor_candidate.invalidate_source() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
 UPDATE contributor_candidate.evidence e SET revoked_at=coalesce(e.revoked_at,clock_timestamp())
 WHERE (e.relation=OLD.relation AND e.record_id=OLD.id) OR EXISTS (
 SELECT 1 FROM contributor_candidate.source_parents p WHERE p.parent_relation=OLD.relation
 AND p.parent_id=OLD.id AND p.child_relation=e.relation AND p.child_id=e.record_id);
 RETURN NEW;
END $$;
CREATE TRIGGER invalidate_source AFTER UPDATE OR DELETE ON contributor_candidate.source_records
 FOR EACH ROW EXECUTE FUNCTION contributor_candidate.invalidate_source();

CREATE FUNCTION contributor_candidate.invalidate_parent_binding() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
 IF TG_OP<>'INSERT' THEN
 UPDATE contributor_candidate.evidence SET revoked_at=coalesce(revoked_at,clock_timestamp())
 WHERE relation=OLD.child_relation AND record_id=OLD.child_id;
 END IF;
 IF TG_OP<>'DELETE' THEN
 UPDATE contributor_candidate.evidence SET revoked_at=coalesce(revoked_at,clock_timestamp())
 WHERE relation=NEW.child_relation AND record_id=NEW.child_id;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER invalidate_parent_binding AFTER INSERT OR UPDATE OR DELETE ON contributor_candidate.source_parents
 FOR EACH ROW EXECUTE FUNCTION contributor_candidate.invalidate_parent_binding();

-- A global opaque generation conservatively invalidates collection on any fixture write.
-- Shared row lock covers a page; writers update this row before they can commit.
CREATE TABLE contributor_candidate.export_generation (singleton boolean PRIMARY KEY CHECK(singleton), value uuid NOT NULL);
INSERT INTO contributor_candidate.export_generation VALUES (true,gen_random_uuid());
REVOKE ALL ON contributor_candidate.export_generation FROM PUBLIC,authenticated;
CREATE FUNCTION contributor_candidate.advance_generation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 UPDATE contributor_candidate.export_generation SET value=gen_random_uuid() WHERE singleton;
 RETURN NULL;
END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['accounts','reviewers','source_records','source_parents','evidence','decisions'] LOOP
 EXECUTE format('CREATE TRIGGER export_changed AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON contributor_candidate.%I FOR EACH STATEMENT EXECUTE FUNCTION contributor_candidate.advance_generation()',t);
 END LOOP;
END $$;
CREATE FUNCTION contributor_candidate.export_checked_page(page_offset integer DEFAULT 0,page_size integer DEFAULT 250,expected_snapshot text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid(); generation uuid; token text; result jsonb;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
 SELECT value INTO generation FROM contributor_candidate.export_generation WHERE singleton FOR SHARE;
 token:=encode(sha256(convert_to(actor::text||':'||generation::text,'UTF8')),'hex');
 IF (page_offset>0 AND expected_snapshot IS NULL) OR (expected_snapshot IS NOT NULL AND expected_snapshot<>token)
 THEN RAISE EXCEPTION 'export_snapshot_changed'; END IF;
 result:=contributor_candidate.export_page(page_offset,page_size);
 RETURN result||jsonb_build_object('snapshot_id',token);
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA contributor_candidate FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION contributor_candidate.export_page(integer,integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION contributor_candidate.export_checked_page(integer,integer,text) TO authenticated;
