-- Disposable synthetic qualification only. Never install in Staging or production.
\set ON_ERROR_STOP on
DO $$
BEGIN
  IF current_database() <> 'solapath_multilineage_lab' THEN
    RAISE EXCEPTION 'disposable database required';
  END IF;
END $$;
CREATE SCHEMA ml_lab;
REVOKE ALL ON SCHEMA ml_lab FROM PUBLIC;
CREATE ROLE ml_lab_untrusted NOLOGIN;
CREATE TABLE ml_lab.controls (
  singleton boolean PRIMARY KEY CHECK(singleton),
  scope_verified boolean NOT NULL,
  release_open boolean NOT NULL, grace_flag boolean NOT NULL,
  binding boolean NOT NULL, enforcement boolean NOT NULL,
  windows int NOT NULL CHECK(windows >= 0)
);
CREATE TABLE ml_lab.session_state (
  singleton boolean PRIMARY KEY CHECK(singleton),
  marker text NOT NULL, expires_at timestamptz NOT NULL, active boolean NOT NULL
);
CREATE TABLE ml_lab.receipt (
  tx text PRIMARY KEY, lineage text NOT NULL CHECK(lineage IN ('old','new')),
  start_at timestamptz NOT NULL, end_at timestamptz NOT NULL CHECK(end_at > start_at),
  source text NOT NULL
);
CREATE TABLE ml_lab.notice (
  notice_key text PRIMARY KEY, tx text NOT NULL, lineage text NOT NULL CHECK(lineage IN ('old','new')),
  start_at timestamptz NOT NULL, end_at timestamptz NOT NULL CHECK(end_at > start_at),
  kind text NOT NULL, adverse boolean NOT NULL DEFAULT false,
  signed_at timestamptz NOT NULL, received_at timestamptz NOT NULL
);
CREATE TABLE ml_lab.frozen_old (
  singleton boolean PRIMARY KEY CHECK(singleton),
  evidence jsonb NOT NULL
);
CREATE FUNCTION ml_lab.old_snapshot() RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'receipts', COALESCE((SELECT jsonb_agg(to_jsonb(r) ORDER BY tx)
      FROM ml_lab.receipt r WHERE lineage='old'),'[]'::jsonb),
    'notices', COALESCE((SELECT jsonb_agg(to_jsonb(n) ORDER BY notice_key)
      FROM ml_lab.notice n WHERE lineage='old'),'[]'::jsonb));
$$;
CREATE FUNCTION ml_lab.snapshot() RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'controls',(SELECT to_jsonb(c) FROM ml_lab.controls c),
    'session',(SELECT to_jsonb(s) FROM ml_lab.session_state s),
    'baseline',(SELECT evidence FROM ml_lab.frozen_old),
    'receipts', COALESCE((SELECT jsonb_agg(to_jsonb(r) ORDER BY tx)
      FROM ml_lab.receipt r),'[]'::jsonb),
    'notices', COALESCE((SELECT jsonb_agg(to_jsonb(n) ORDER BY notice_key)
      FROM ml_lab.notice n),'[]'::jsonb));
$$;
-- All values below are manufactured for this private test database. No Apple lookup.
CREATE FUNCTION ml_lab.reset_fixture() RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path='' AS $$
DECLARE base timestamptz := clock_timestamp() - interval '135 seconds';
BEGIN
  TRUNCATE ml_lab.controls,ml_lab.session_state,ml_lab.receipt,ml_lab.notice,ml_lab.frozen_old;
  INSERT INTO ml_lab.controls VALUES (true,true,false,false,false,false,0);
  INSERT INTO ml_lab.session_state VALUES (true,'synthetic-session',clock_timestamp()+interval '600 seconds',true);
  INSERT INTO ml_lab.receipt
    SELECT 'old-'||lpad(i::text,2,'0'),'old',base-interval '1000 seconds'-(28-i)*interval '60 seconds',
      base-interval '1000 seconds'-(27-i)*interval '60 seconds','seed'
    FROM generate_series(1,27) i;
  INSERT INTO ml_lab.notice
    SELECT 'old-gap-'||i,'old-missing-'||i,'old',
      base-interval '1000 seconds'+(i-1)*interval '60 seconds',
      base-interval '1000 seconds'+i*interval '60 seconds','ordinary',false,
      base-interval '999 seconds'+i*interval '60 seconds',
      base-interval '998.000001 seconds'+i*interval '60 seconds'
    FROM generate_series(1,6) i;
  INSERT INTO ml_lab.notice VALUES ('old-terminal','old-27','old',
    base-interval '1060 seconds',base-interval '1000 seconds','terminal',false,
    base-interval '600.000001 seconds',base-interval '599.000002 seconds');
  INSERT INTO ml_lab.receipt
    SELECT 'new-'||lpad(i::text,2,'0'),'new',
      base-(5-i)*interval '60 seconds',base-(4-i)*interval '60 seconds','seed'
    FROM generate_series(1,4) i;
  INSERT INTO ml_lab.notice
    SELECT 'new-notice-'||i,'new-'||lpad((4+i)::text,2,'0'),'new',
      base+(i-1)*interval '60 seconds',base+i*interval '60 seconds','ordinary',false,
      base+(i-1)*interval '60 seconds',base+(i-1)*interval '60 seconds'+interval '1 microsecond'
    FROM generate_series(1,3) i;
  INSERT INTO ml_lab.frozen_old VALUES (true,ml_lab.old_snapshot());
END $$;
-- The evidence shape is a stand-in for trusted, independently verified SDK output.
-- Equality here is a synthetic contract test, not a signature check or live adapter.
CREATE FUNCTION ml_lab.expected_evidence() RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object(
  'mode','SYNTHETIC_ONLY',
  'old_status',2,'old_retry',false,'old_grace',false,
  'old_terminal',(SELECT to_jsonb(r) FROM ml_lab.receipt r WHERE lineage='old' ORDER BY end_at DESC LIMIT 1),
  'new_status',1,'new_retry',false,'new_grace',false,
  'new_predecessor',(SELECT to_jsonb(r) FROM ml_lab.receipt r WHERE lineage='new' ORDER BY end_at DESC LIMIT 1),
  'chain',COALESCE((SELECT jsonb_agg(jsonb_build_object('tx',tx,'lineage',lineage,
      'start_at',start_at,'end_at',end_at,'verified',true,'revoked',false,'upgraded',false)
      ORDER BY start_at,tx) FROM ml_lab.notice WHERE lineage='new'),'[]'::jsonb),
  'current',(SELECT jsonb_build_object('tx',tx,'lineage',lineage,'start_at',start_at,'end_at',end_at)
     FROM ml_lab.notice WHERE lineage='new' ORDER BY end_at DESC LIMIT 1)
 );
$$;
CREATE FUNCTION ml_lab.make_request() RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('snapshot',ml_lab.snapshot(),'evidence',ml_lab.expected_evidence(),
   'verified_at',clock_timestamp(),'session','synthetic-session');
$$;
-- Private lab stand-in for the existing customer-sandbox writer. Fault hooks are lab only.
CREATE FUNCTION ml_lab.synthetic_writer(p_tx text,p_start timestamptz,p_end timestamptz)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path='' AS $$
BEGIN
  IF current_setting('ml_lab.writer_fault',true) = 'skip' THEN RETURN; END IF;
  INSERT INTO ml_lab.receipt VALUES(p_tx,'new',p_start,p_end,'synthetic-proof');
  IF current_setting('ml_lab.writer_fault',true) = 'old' THEN
    UPDATE ml_lab.receipt SET source='invalid-change' WHERE tx='old-01';
  ELSIF current_setting('ml_lab.writer_fault',true) = 'control' THEN
    UPDATE ml_lab.controls SET binding=true;
  ELSIF current_setting('ml_lab.writer_fault',true) = 'notice' THEN
    UPDATE ml_lab.notice SET adverse=true WHERE notice_key='old-gap-1';
  END IF;
END $$;
CREATE FUNCTION ml_lab.apply_review(p jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path='' AS $$
DECLARE before_state jsonb; after_state jsonb; remaining jsonb;
  c ml_lab.controls%ROWTYPE; s ml_lab.session_state%ROWTYPE;
  candidate ml_lab.notice%ROWTYPE; pred_end timestamptz;
  prior_end timestamptz; n ml_lab.notice%ROWTYPE;
  t timestamptz; verified timestamptz; inserted_count integer := 0;
BEGIN
  IF current_database() <> 'solapath_multilineage_lab' OR current_user <> 'postgres' THEN
    RAISE EXCEPTION 'lab-only operator';
  END IF;
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'isolation_not_read_committed';
  END IF;
  IF NOT pg_try_advisory_xact_lock(732604,1701) THEN RAISE EXCEPTION 'reconcile_busy'; END IF;
  LOCK TABLE ml_lab.receipt IN SHARE ROW EXCLUSIVE MODE NOWAIT;
  LOCK TABLE ml_lab.controls,ml_lab.session_state,ml_lab.notice,ml_lab.frozen_old IN SHARE MODE NOWAIT;
  t:=clock_timestamp();
  IF p IS NULL OR jsonb_typeof(p) IS DISTINCT FROM 'object' OR
    NOT (p ?& ARRAY['snapshot','evidence','verified_at','session']) OR
    (SELECT count(*) FROM jsonb_object_keys(p)) <> 4 THEN
    RAISE EXCEPTION 'request_shape';
  END IF;
  before_state:=ml_lab.snapshot();
  IF p->'snapshot' IS DISTINCT FROM before_state THEN RAISE EXCEPTION 'snapshot_changed'; END IF;
  SELECT * INTO STRICT c FROM ml_lab.controls;
  SELECT * INTO STRICT s FROM ml_lab.session_state;
  IF NOT c.scope_verified OR c.release_open OR c.grace_flag OR c.binding OR c.enforcement OR c.windows<>0 THEN
    RAISE EXCEPTION 'scope_or_controls';
  END IF;
  IF p->>'session' IS DISTINCT FROM s.marker OR NOT s.active OR s.expires_at<=t THEN
    RAISE EXCEPTION 'session_invalid';
  END IF;
  IF (SELECT evidence FROM ml_lab.frozen_old) IS DISTINCT FROM ml_lab.old_snapshot() OR
     (SELECT count(*) FROM ml_lab.receipt WHERE lineage='old')<>27 OR
     (SELECT count(*) FROM ml_lab.notice WHERE lineage='old' AND kind='ordinary')<>6 OR
     (SELECT count(*) FROM ml_lab.notice WHERE lineage='old' AND kind='terminal')<>1 OR
     EXISTS(SELECT 1 FROM ml_lab.notice WHERE lineage='old' AND adverse) THEN
    RAISE EXCEPTION 'historical_changed';
  END IF;
  -- Reject any overlapping stored periods, regardless of lineage.
  IF EXISTS(SELECT 1 FROM ml_lab.receipt a JOIN ml_lab.receipt b ON a.tx<b.tx
      AND a.start_at<b.end_at AND b.start_at<a.end_at) THEN RAISE EXCEPTION 'receipt_overlap'; END IF;
  IF EXISTS(SELECT 1 FROM ml_lab.receipt WHERE start_at<=t AND end_at>t) THEN
    RAISE EXCEPTION 'current_exists';
  END IF;
  IF (SELECT max(end_at) FROM ml_lab.receipt WHERE lineage='old') >=
     (SELECT min(start_at) FROM ml_lab.receipt WHERE lineage='new') THEN
    RAISE EXCEPTION 'lineage_boundary';
  END IF;
  SELECT max(end_at) INTO pred_end FROM ml_lab.receipt WHERE lineage='new';
  IF pred_end IS NULL OR (SELECT count(*) FROM ml_lab.receipt WHERE lineage='new')<>4 OR
    (SELECT count(*) FROM ml_lab.notice WHERE lineage='new')<>3 THEN RAISE EXCEPTION 'scope_count'; END IF;
  prior_end:=pred_end;
  FOR n IN SELECT * FROM ml_lab.notice WHERE lineage='new' ORDER BY start_at,tx LOOP
    IF n.kind<>'ordinary' OR n.adverse OR n.start_at<>prior_end OR
       n.signed_at>t OR n.received_at>t OR n.received_at<n.signed_at OR
       EXISTS(SELECT 1 FROM ml_lab.receipt WHERE tx=n.tx) THEN
      RAISE EXCEPTION 'successor_conflict';
    END IF;
    prior_end:=n.end_at; candidate:=n;
  END LOOP;
  IF candidate.tx IS NULL OR candidate.start_at>t OR candidate.end_at<=t THEN
    RAISE EXCEPTION 'no_current_successor';
  END IF;
  IF jsonb_typeof(p->'verified_at') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'proof_freshness'; END IF;
  verified:=(p->>'verified_at')::timestamptz;
  IF verified IS NULL OR verified>t OR verified<t-interval '60 seconds' THEN RAISE EXCEPTION 'proof_freshness'; END IF;
  IF p->'evidence' IS DISTINCT FROM ml_lab.expected_evidence() THEN RAISE EXCEPTION 'proof_mismatch'; END IF;
  PERFORM ml_lab.synthetic_writer(candidate.tx,candidate.start_at,candidate.end_at);
  after_state:=ml_lab.snapshot();
  SELECT COALESCE(jsonb_agg(value ORDER BY value->>'tx'),'[]'::jsonb)
    INTO remaining
    FROM jsonb_array_elements(after_state->'receipts')
    WHERE value->>'tx'<>candidate.tx;
  -- Count the candidate separately; remaining above intentionally excludes it.
  SELECT count(*) INTO inserted_count FROM ml_lab.receipt WHERE tx=candidate.tx
    AND lineage='new' AND start_at=candidate.start_at AND end_at=candidate.end_at AND source='synthetic-proof';
  IF (after_state-'receipts') IS DISTINCT FROM (before_state-'receipts') OR
     remaining IS DISTINCT FROM before_state->'receipts' OR inserted_count<>1 OR
     ml_lab.old_snapshot() IS DISTINCT FROM (SELECT evidence FROM ml_lab.frozen_old) OR
     (SELECT count(*) FROM ml_lab.receipt WHERE start_at<=clock_timestamp() AND end_at>clock_timestamp())<>1 OR
     clock_timestamp()>=candidate.end_at OR clock_timestamp()>=s.expires_at OR
     clock_timestamp()>verified+interval '60 seconds' THEN
    RAISE EXCEPTION 'postcondition_failed';
  END IF;
  RETURN jsonb_build_object('status','SYNTHETIC_CURRENT_ONLY_COMMITTED',
    'inserted',1,'historical_inserted',0,'release_authorized',false);
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA ml_lab FROM PUBLIC,ml_lab_untrusted;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ml_lab FROM PUBLIC,ml_lab_untrusted;
-- Grant schema visibility only, to check the operator's execute privilege explicitly.
GRANT USAGE ON SCHEMA ml_lab TO ml_lab_untrusted;
