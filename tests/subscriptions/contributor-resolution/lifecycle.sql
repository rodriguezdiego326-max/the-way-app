-- Offline audit lifecycle. No retention period or production purge policy is implied.
CREATE FUNCTION contributor_candidate.protect_audit_binding() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP IN ('DELETE','TRUNCATE') THEN RAISE EXCEPTION 'audit_removal_denied'; END IF;
 IF OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at
 THEN RAISE EXCEPTION 'revocation_immutable'; END IF;
 IF TG_TABLE_NAME='evidence' THEN
  IF (to_jsonb(NEW)-'revoked_at') IS DISTINCT FROM (to_jsonb(OLD)-'revoked_at')
  THEN RAISE EXCEPTION 'evidence_binding_immutable'; END IF;
 ELSE
  IF (to_jsonb(NEW)-ARRAY['revoked_at','revoked_by']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['revoked_at','revoked_by'])
  THEN RAISE EXCEPTION 'decision_binding_immutable'; END IF;
  IF OLD.revoked_at IS NOT NULL AND NEW.revoked_by IS DISTINCT FROM OLD.revoked_by
  THEN RAISE EXCEPTION 'revocation_immutable'; END IF;
  IF NEW.revoked_at IS NULL AND NEW.revoked_by IS NOT NULL
  THEN RAISE EXCEPTION 'invalid_revocation'; END IF;
 END IF;
 IF NEW.revoked_at>clock_timestamp() THEN RAISE EXCEPTION 'invalid_revocation'; END IF;
 RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['evidence','decisions'] LOOP
 EXECUTE format('CREATE TRIGGER protect_binding BEFORE UPDATE OR DELETE ON contributor_candidate.%I FOR EACH ROW EXECUTE FUNCTION contributor_candidate.protect_audit_binding()',t);
 EXECUTE format('CREATE TRIGGER protect_removal BEFORE TRUNCATE ON contributor_candidate.%I FOR EACH STATEMENT EXECUTE FUNCTION contributor_candidate.protect_audit_binding()',t);
 END LOOP;
END $$;
CREATE FUNCTION contributor_candidate.revoke_reviewer_evidence() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.id IS DISTINCT FROM OLD.id THEN RAISE EXCEPTION 'reviewer_identity_immutable'; END IF;
 IF OLD.active AND NOT NEW.active THEN
  UPDATE contributor_candidate.evidence SET revoked_at=coalesce(revoked_at,clock_timestamp()) WHERE reviewer=OLD.id;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER revoke_reviewer_evidence BEFORE UPDATE ON contributor_candidate.reviewers
 FOR EACH ROW EXECUTE FUNCTION contributor_candidate.revoke_reviewer_evidence();
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA contributor_candidate FROM PUBLIC;
