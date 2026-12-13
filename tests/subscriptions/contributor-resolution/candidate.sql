-- Isolated candidate only. source_records is a synthetic adapter, not production schema.
CREATE SCHEMA contributor_candidate;
REVOKE ALL ON SCHEMA contributor_candidate FROM PUBLIC;
CREATE TABLE contributor_candidate.accounts (id uuid PRIMARY KEY);
CREATE TABLE contributor_candidate.reviewers (id uuid PRIMARY KEY, active boolean NOT NULL);
CREATE TABLE contributor_candidate.source_records (
 relation text NOT NULL CHECK (relation IN ('library_sources','source_batches','source_chunks','sources')),
 id uuid NOT NULL, body jsonb NOT NULL, deleted_at timestamptz, PRIMARY KEY(relation,id)
);
-- Private evidence is provisioned by a trusted adapter, never by the requester RPC.
CREATE TABLE contributor_candidate.evidence (
 id uuid PRIMARY KEY,
 subject uuid NOT NULL REFERENCES contributor_candidate.accounts(id),
 relation text NOT NULL, record_id uuid NOT NULL,
 fingerprint bytea NOT NULL, reviewer uuid NOT NULL REFERENCES contributor_candidate.reviewers(id),
 action text NOT NULL CHECK(action IN ('contributed','verified')),
 occurred_at timestamptz NOT NULL, revoked_at timestamptz,
 FOREIGN KEY(relation,record_id) REFERENCES contributor_candidate.source_records(relation,id)
);
CREATE TABLE contributor_candidate.decisions (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 subject uuid NOT NULL REFERENCES contributor_candidate.accounts(id), relation text NOT NULL, record_id uuid NOT NULL,
 fingerprint bytea NOT NULL, reviewer uuid NOT NULL, evidence_ref uuid NOT NULL REFERENCES contributor_candidate.evidence(id),
 action text NOT NULL CHECK(action IN ('contributed','verified')),
 occurred_at timestamptz NOT NULL, decided_at timestamptz NOT NULL DEFAULT now(),
 revoked_at timestamptz, revoked_by uuid,
 FOREIGN KEY(relation,record_id) REFERENCES contributor_candidate.source_records(relation,id)
);
CREATE UNIQUE INDEX one_active_contributor_decision ON contributor_candidate.decisions(subject,relation,record_id)
 WHERE revoked_at IS NULL;
REVOKE ALL ON ALL TABLES IN SCHEMA contributor_candidate FROM PUBLIC, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA contributor_candidate FROM PUBLIC, authenticated;

CREATE FUNCTION contributor_candidate.resolve(subject_id uuid, source_relation text, source_id uuid,
 evidence uuid, contribution_action text, contribution_time timestamptz, expected_fingerprint bytea)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid(); source_digest bytea; decision_id bigint;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM contributor_candidate.reviewers WHERE id=actor AND active)
 THEN RAISE EXCEPTION 'contributor_resolution_denied'; END IF;
 IF subject_id IS NULL OR evidence IS NULL OR contribution_time IS NULL OR contribution_time>now()
 OR contribution_action IS NULL OR contribution_action NOT IN ('contributed','verified') THEN RAISE EXCEPTION 'invalid_resolution'; END IF;
 SELECT sha256(convert_to(body::text,'UTF8')) INTO source_digest
 FROM contributor_candidate.source_records WHERE relation=source_relation AND id=source_id AND deleted_at IS NULL FOR SHARE;
 IF source_digest IS NULL OR expected_fingerprint IS NULL OR source_digest<>expected_fingerprint
 THEN RAISE EXCEPTION 'source_changed_or_missing'; END IF;
 IF source_relation='source_chunks' AND NOT EXISTS (
 SELECT 1 FROM contributor_candidate.source_parents p
 JOIN contributor_candidate.source_records r ON r.relation=p.parent_relation AND r.id=p.parent_id
 WHERE p.child_relation=source_relation AND p.child_id=source_id AND r.deleted_at IS NULL)
 THEN RAISE EXCEPTION 'source_parent_missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM contributor_candidate.evidence e
 WHERE e.id=evidence AND e.subject=subject_id AND e.relation=source_relation AND e.record_id=source_id
 AND e.fingerprint=source_digest AND e.reviewer=actor AND e.action=contribution_action
 AND e.occurred_at=contribution_time AND e.revoked_at IS NULL FOR SHARE)
 THEN RAISE EXCEPTION 'evidence_binding_invalid'; END IF;
 INSERT INTO contributor_candidate.decisions(subject,relation,record_id,fingerprint,reviewer,evidence_ref,action,occurred_at)
 VALUES(subject_id,source_relation,source_id,source_digest,actor,evidence,contribution_action,contribution_time)
 RETURNING id INTO decision_id;
 RETURN decision_id;
END $$;

CREATE FUNCTION contributor_candidate.revoke(decision_id bigint) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid();
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM contributor_candidate.reviewers WHERE id=actor AND active)
 THEN RAISE EXCEPTION 'contributor_resolution_denied'; END IF;
 UPDATE contributor_candidate.decisions SET revoked_at=now(),revoked_by=actor WHERE id=decision_id AND revoked_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'active_decision_missing'; END IF;
END $$;

CREATE FUNCTION contributor_candidate.export_page(page_offset integer DEFAULT 0, page_size integer DEFAULT 250)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor uuid:=auth.uid(); result jsonb;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'authentication_required'; END IF;
 IF page_offset IS NULL OR page_size IS NULL OR page_offset<0 OR page_size<1 OR page_size>250
 THEN RAISE EXCEPTION 'invalid_page'; END IF;
 WITH valid AS (
  SELECT d.id,d.relation,d.action,d.occurred_at FROM contributor_candidate.decisions d
  JOIN contributor_candidate.source_records r ON r.relation=d.relation AND r.id=d.record_id
  JOIN contributor_candidate.evidence e ON e.id=d.evidence_ref
   AND e.subject=d.subject AND e.relation=d.relation AND e.record_id=d.record_id
   AND e.fingerprint=d.fingerprint AND e.reviewer=d.reviewer AND e.action=d.action
   AND e.occurred_at=d.occurred_at AND e.revoked_at IS NULL
  JOIN contributor_candidate.reviewers v ON v.id=d.reviewer AND v.active
  WHERE (d.relation<>'source_chunks' OR EXISTS (
   SELECT 1 FROM contributor_candidate.source_parents p
   JOIN contributor_candidate.source_records parent ON parent.relation=p.parent_relation AND parent.id=p.parent_id
   WHERE p.child_relation=d.relation AND p.child_id=d.record_id AND parent.deleted_at IS NULL))
  AND d.subject=actor AND d.revoked_at IS NULL AND r.deleted_at IS NULL AND d.fingerprint=sha256(convert_to(r.body::text,'UTF8'))
 ), page AS (SELECT * FROM valid ORDER BY id OFFSET page_offset LIMIT page_size)
 SELECT jsonb_build_object('total',(SELECT count(*) FROM valid),'rows',coalesce(
 (SELECT jsonb_agg(jsonb_build_object('source_kind',relation,'action',action,'occurred_at',occurred_at) ORDER BY id) FROM page),'[]'::jsonb)) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA contributor_candidate FROM PUBLIC;
GRANT USAGE ON SCHEMA contributor_candidate TO authenticated;
GRANT EXECUTE ON FUNCTION contributor_candidate.resolve(uuid,text,uuid,uuid,text,timestamptz,bytea),
 contributor_candidate.revoke(bigint),contributor_candidate.export_page(integer,integer) TO authenticated;
