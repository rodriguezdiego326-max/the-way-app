-- Review-only disposable SQL exercise; no actual Auth, provider or billing records.
BEGIN;
CREATE TEMP TABLE qualification_run (run_id uuid PRIMARY KEY, approved boolean NOT NULL, commercial_rights boolean NOT NULL, closes_at timestamptz NOT NULL, max_calls int NOT NULL CHECK(max_calls BETWEEN 1 AND 8), budget_micros int NOT NULL CHECK(budget_micros=250000), used_calls int NOT NULL DEFAULT 0, consumed_micros int NOT NULL DEFAULT 0) ON COMMIT DROP;
CREATE TEMP TABLE qualification_slot (run_id uuid NOT NULL, account uuid NOT NULL, session uuid NOT NULL, attempt_id uuid NOT NULL, expected_sha256 text NOT NULL CHECK(expected_sha256 ~ '^[0-9a-f]{64}$'), claimed boolean NOT NULL DEFAULT false, body_sha256 text, cost_micros int, PRIMARY KEY(run_id,attempt_id)) ON COMMIT DROP;
CREATE FUNCTION pg_temp.claim_staging_provider_attempt(p_run uuid,p_account uuid,p_session uuid,p_attempt uuid,p_sha text,p_cost integer,p_now timestamptz) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r pg_temp.qualification_run%rowtype; slot pg_temp.qualification_slot%rowtype;
BEGIN
 IF p_sha IS NULL OR p_sha !~ '^[0-9a-f]{64}$' OR p_cost IS NULL OR p_cost NOT BETWEEN 1 AND 14505 OR p_now IS NULL THEN RETURN false; END IF;
 -- A single locked run row serializes claims across Edge isolates. Actual
 -- deployment would use clock_timestamp(), not a caller-supplied time.
 SELECT * INTO r FROM pg_temp.qualification_run WHERE run_id=p_run FOR UPDATE;
 IF NOT FOUND OR NOT r.approved OR NOT r.commercial_rights OR r.closes_at<=p_now OR r.used_calls>=r.max_calls OR r.consumed_micros+p_cost>r.budget_micros THEN RETURN false; END IF;
 SELECT * INTO slot FROM pg_temp.qualification_slot WHERE run_id=p_run AND account=p_account AND session=p_session AND attempt_id=p_attempt FOR UPDATE;
 IF NOT FOUND OR slot.claimed OR slot.expected_sha256 IS DISTINCT FROM p_sha THEN RETURN false; END IF;
 UPDATE pg_temp.qualification_slot SET claimed=true,body_sha256=p_sha,cost_micros=p_cost WHERE run_id=p_run AND attempt_id=p_attempt;
 UPDATE pg_temp.qualification_run SET used_calls=used_calls+1,consumed_micros=consumed_micros+p_cost WHERE run_id=p_run;
 RETURN true;
END $$;
INSERT INTO qualification_run(run_id,approved,commercial_rights,closes_at,max_calls,budget_micros) VALUES('00000000-0000-4000-8000-000000000001',true,true,'2026-12-21 10:30:00+00',8,250000);
INSERT INTO qualification_slot(run_id,account,session,attempt_id,expected_sha256)
SELECT '00000000-0000-4000-8000-000000000001',CASE WHEN n<=14 THEN '00000000-0000-4000-8000-000000000002'::uuid ELSE '00000000-0000-4000-8000-000000000003'::uuid END,CASE WHEN n<=14 THEN '00000000-0000-4000-8000-000000000004'::uuid ELSE '00000000-0000-4000-8000-000000000005'::uuid END,('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,repeat('a',64) FROM generate_series(11,18) n;
DO $$
DECLARE rid uuid:='00000000-0000-4000-8000-000000000001'; a uuid:='00000000-0000-4000-8000-000000000002'; s uuid:='00000000-0000-4000-8000-000000000004'; t timestamptz:='2026-12-21 10:00:00+00'; h text:=repeat('a',64); slot record; n int:=0;
BEGIN
 IF pg_temp.claim_staging_provider_attempt(rid,a,s,'00000000-0000-4000-8000-000000000011',h,14505,'2026-12-21 10:30:00+00') THEN RAISE EXCEPTION 'expired accepted'; END IF;
 IF pg_temp.claim_staging_provider_attempt(rid,a,'00000000-0000-4000-8000-000000000099','00000000-0000-4000-8000-000000000011',h,14505,t) THEN RAISE EXCEPTION 'wrong session'; END IF;
 IF pg_temp.claim_staging_provider_attempt(rid,a,s,'00000000-0000-4000-8000-000000000014',h,14506,t) THEN RAISE EXCEPTION 'cost above bound'; END IF;
 IF pg_temp.claim_staging_provider_attempt(rid,a,s,'00000000-0000-4000-8000-000000000014','bad',1,t) THEN RAISE EXCEPTION 'invalid hash'; END IF;
 IF pg_temp.claim_staging_provider_attempt(rid,a,s,'00000000-0000-4000-8000-000000000014',repeat('b',64),1,t) THEN RAISE EXCEPTION 'nonapproved body hash'; END IF;
 FOR slot IN SELECT account,session,attempt_id FROM qualification_slot ORDER BY attempt_id LOOP
  IF NOT pg_temp.claim_staging_provider_attempt(rid,slot.account,slot.session,slot.attempt_id,h,14505,t) THEN RAISE EXCEPTION 'expected slot rejected'; END IF;
  n:=n+1;
  IF pg_temp.claim_staging_provider_attempt(rid,slot.account,slot.session,slot.attempt_id,h,14505,t) THEN RAISE EXCEPTION 'replay accepted'; END IF;
 END LOOP;
 IF n<>8 OR pg_temp.claim_staging_provider_attempt(rid,a,s,'00000000-0000-4000-8000-000000000019',h,1,t) THEN RAISE EXCEPTION 'exceeded cap'; END IF;
 IF (SELECT used_calls FROM qualification_run WHERE run_id=rid)<>8 OR (SELECT consumed_micros FROM qualification_run WHERE run_id=rid)<>116040 THEN RAISE EXCEPTION 'wrong totals'; END IF;
END $$;
SELECT used_calls,consumed_micros,(SELECT count(*) FROM qualification_slot WHERE claimed) AS claims,(SELECT count(*) FROM qualification_slot WHERE NOT claimed) AS unclaimed FROM qualification_run;
ROLLBACK;