-- OFFLINE PROTOTYPE ONLY. No migration, scheduler or production activation.
CREATE SCHEMA unsubscribe_retention_candidate;
REVOKE ALL ON SCHEMA unsubscribe_retention_candidate FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE unsubscribe_retention_candidate.controls(enabled boolean NOT NULL, restore_ready boolean NOT NULL);
INSERT INTO unsubscribe_retention_candidate.controls VALUES(false,false);
CREATE TABLE unsubscribe_retention_candidate.holds(
 profile_id uuid PRIMARY KEY, owner_ref text NOT NULL CHECK(length(owner_ref)>0),
 review_at timestamptz NOT NULL, released_at timestamptz
);
ALTER TABLE unsubscribe_retention_candidate.controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE unsubscribe_retention_candidate.holds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA unsubscribe_retention_candidate FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION unsubscribe_retention_candidate.due(issued timestamptz, expiry timestamptz, used timestamptz, at_time timestamptz)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT coalesce(isfinite(issued) AND isfinite(expiry) AND isfinite(at_time)
 AND expiry>=issued AND (used IS NULL OR (isfinite(used) AND used>=issued))
 AND greatest(expiry,used)<=at_time-interval '2160 hours',false)
$$;
-- Require caller-established deadlines before the statement starts.
CREATE FUNCTION unsubscribe_retention_candidate.require_bounded_context()
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE statement_ms bigint; lock_ms bigint; idle_ms bigint;
BEGIN
 SELECT setting::bigint INTO statement_ms FROM pg_settings WHERE name='statement_timeout';
 SELECT setting::bigint INTO lock_ms FROM pg_settings WHERE name='lock_timeout';
 SELECT setting::bigint INTO idle_ms FROM pg_settings WHERE name='idle_in_transaction_session_timeout';
 IF statement_ms IS NULL OR statement_ms NOT BETWEEN 1 AND 30000
 OR lock_ms IS NULL OR lock_ms NOT BETWEEN 1 AND 5000
 OR idle_ms IS NULL OR idle_ms NOT BETWEEN 1 AND 30000 THEN
  RAISE EXCEPTION 'retention_deadline_required';
 END IF;
 IF current_setting('transaction_isolation')<>'read committed' THEN
  RAISE EXCEPTION 'retention_read_committed_required';
 END IF;
END $$;
-- Private plan snapshots contain sensitive internal fields; never publish or expose them.
CREATE FUNCTION unsubscribe_retention_candidate.plan(batch_size integer DEFAULT 100)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE result jsonb;
BEGIN
 PERFORM unsubscribe_retention_candidate.require_bounded_context();
 IF batch_size IS NULL OR batch_size<1 OR batch_size>100 THEN RAISE EXCEPTION 'invalid_batch_size'; END IF;
 SELECT coalesce(jsonb_agg(row_data ORDER BY profile_id),'[]'::jsonb) INTO result FROM (
 SELECT t.profile_id,to_jsonb(t) row_data FROM private.communication_email_unsubscribe_tests t
 WHERE unsubscribe_retention_candidate.due(t.issued_at,t.expires_at,t.used_at,clock_timestamp())
 AND NOT EXISTS(SELECT 1 FROM unsubscribe_retention_candidate.holds h WHERE h.profile_id=t.profile_id AND h.released_at IS NULL)
 AND NOT EXISTS(SELECT 1 FROM private.communication_branded_owner_attempts b WHERE b.token_hash=t.token_hash)
 ORDER BY t.profile_id LIMIT batch_size) q;
 RETURN result;
END $$;
CREATE FUNCTION unsubscribe_retention_candidate.apply_plan(plan jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE item jsonb; current_row private.communication_email_unsubscribe_tests%rowtype; removed integer:=0;
BEGIN
 PERFORM unsubscribe_retention_candidate.require_bounded_context();
 LOCK TABLE unsubscribe_retention_candidate.controls IN SHARE MODE;
 IF (SELECT count(*) FROM unsubscribe_retention_candidate.controls WHERE enabled AND restore_ready)<>1
 OR (SELECT count(*) FROM unsubscribe_retention_candidate.controls)<>1 THEN RAISE EXCEPTION 'retention_activation_blocked'; END IF;
 IF jsonb_typeof(plan) IS DISTINCT FROM 'array' OR jsonb_array_length(plan)>100 THEN RAISE EXCEPTION 'invalid_plan'; END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(plan))<>(SELECT count(DISTINCT value->>'profile_id') FROM jsonb_array_elements(plan)) THEN RAISE EXCEPTION 'invalid_plan'; END IF;
 -- Serialize hold additions and branded-token mutations with this bounded transaction.
 LOCK TABLE unsubscribe_retention_candidate.holds,private.communication_branded_owner_attempts IN SHARE MODE;
 FOR item IN SELECT value FROM jsonb_array_elements(plan) ORDER BY value->>'profile_id' LOOP
  SELECT * INTO current_row FROM private.communication_email_unsubscribe_tests WHERE profile_id=(item->>'profile_id')::uuid FOR UPDATE;
  IF NOT FOUND OR to_jsonb(current_row) IS DISTINCT FROM item THEN CONTINUE; END IF;
  IF NOT unsubscribe_retention_candidate.due(current_row.issued_at,current_row.expires_at,current_row.used_at,clock_timestamp()) THEN CONTINUE; END IF;
  IF EXISTS(SELECT 1 FROM unsubscribe_retention_candidate.holds h WHERE h.profile_id=current_row.profile_id AND h.released_at IS NULL)
  OR EXISTS(SELECT 1 FROM private.communication_branded_owner_attempts b WHERE b.token_hash=current_row.token_hash) THEN CONTINUE; END IF;
  DELETE FROM private.communication_email_unsubscribe_tests WHERE profile_id=current_row.profile_id;
  removed:=removed+1;
 END LOOP;
 RETURN removed;
END $$;
-- Count-only operator boundary. Plans never leave this database call.
-- This remains an invoker-only offline candidate; no hosted role is granted access.
CREATE FUNCTION unsubscribe_retention_candidate.preview_batch(batch_size integer DEFAULT 100)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 RETURN jsonb_array_length(unsubscribe_retention_candidate.plan(batch_size));
END $$;
CREATE FUNCTION unsubscribe_retention_candidate.run_batch(batch_size integer DEFAULT 100)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE private_plan jsonb;
BEGIN
 private_plan:=unsubscribe_retention_candidate.plan(batch_size);
 RETURN unsubscribe_retention_candidate.apply_plan(private_plan);
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA unsubscribe_retention_candidate FROM PUBLIC,anon,authenticated,service_role;
