-- Review-only exact prompt slot exercise. Temporary objects only.
-- Never install this against a customer host. Session/consent here are synthetic;
-- production-like hosted scope must check the real Auth session and consent.
BEGIN;
CREATE TEMP TABLE ask_provider_run (id uuid primary key, approved boolean not null default false,
 opened_at timestamptz not null, closes_at timestamptz not null,
 max_calls integer not null check(max_calls=4), budget_micros integer not null check(budget_micros=250000),
 used_calls integer not null default 0 check(used_calls between 0 and 4),
 reserved_micros integer not null default 0 check(reserved_micros between 0 and 250000),
 check(closes_at>opened_at and closes_at<=opened_at+interval '30 minutes')) ON COMMIT DROP;
CREATE TEMP TABLE ask_provider_slot (run_id uuid not null references ask_provider_run(id),
 slot text not null check(slot in ('en-initial','en-follow-up','es-initial','es-follow-up')),
 account uuid not null, session uuid not null, sha text not null check(sha ~ '^[0-9a-f]{64}$'),
 cost integer not null check(cost between 1 and 40000), claimed_at timestamptz,
 primary key (run_id,slot), unique(run_id,sha)) ON COMMIT DROP;
CREATE FUNCTION pg_temp.claim_exact_ask_slot(p_run uuid,p_slot text,p_account uuid,p_session uuid,p_sha text)
 RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE r pg_temp.ask_provider_run%rowtype; s pg_temp.ask_provider_slot%rowtype; n timestamptz;
BEGIN
 -- No caller-supplied clock, cost, maximum or expiration. Serialize all claims on one run row.
 SELECT * INTO r FROM pg_temp.ask_provider_run WHERE id=p_run FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 n:=clock_timestamp();
 IF NOT r.approved OR n<r.opened_at OR n>=r.closes_at OR r.used_calls>=r.max_calls THEN RETURN false; END IF;
 SELECT * INTO s FROM pg_temp.ask_provider_slot
 WHERE run_id=p_run AND slot=p_slot AND account=p_account AND session=p_session FOR UPDATE;
 IF NOT FOUND OR s.claimed_at IS NOT NULL OR s.sha IS DISTINCT FROM p_sha OR r.reserved_micros+s.cost>r.budget_micros OR clock_timestamp()>=r.closes_at THEN RETURN false; END IF;
 UPDATE pg_temp.ask_provider_slot SET claimed_at=clock_timestamp() WHERE run_id=p_run AND slot=p_slot;
 UPDATE pg_temp.ask_provider_run SET used_calls=used_calls+1,reserved_micros=reserved_micros+s.cost WHERE id=p_run;
 RETURN true;
END $$;
INSERT INTO ask_provider_run(id,opened_at,closes_at,max_calls,budget_micros)
VALUES ('00000000-0000-4000-8000-000000000001',clock_timestamp()-interval '1 second',clock_timestamp()+interval '20 minutes',4,250000);
INSERT INTO ask_provider_slot(run_id,slot,account,session,sha,cost) VALUES
('00000000-0000-4000-8000-000000000001','en-initial','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000004','eb6cfe8b0b21c1120f3519f229e9186908b222ffa7e1229b09748a38e3a32e85',11995),
('00000000-0000-4000-8000-000000000001','en-follow-up','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000004','0073c33d3155afb366cb2daf824b80a94f1173766d2c204337deb27b95ad594e',12083),
('00000000-0000-4000-8000-000000000001','es-initial','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000005','cc282af2b0a9f115cbd46f06aa7322fc2a1ce4d6eb1e2a9931c8c3d6aa707e57',11995),
('00000000-0000-4000-8000-000000000001','es-follow-up','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000005','2f596a11b5a0fe8a29834b49b5b827c224417cd5a7f353878bc2f4082219f6f2',12080);
DO $$
DECLARE a pg_temp.ask_provider_slot%rowtype; t record; rid uuid:='00000000-0000-4000-8000-000000000001'; n integer:=0;
BEGIN
 SELECT * INTO a FROM pg_temp.ask_provider_slot WHERE slot='en-initial';
 IF pg_temp.claim_exact_ask_slot(rid,a.slot,a.account,a.session,a.sha) THEN RAISE EXCEPTION 'not approved'; END IF;
 UPDATE pg_temp.ask_provider_run SET approved=true WHERE id=rid;
 IF pg_temp.claim_exact_ask_slot(rid,a.slot,a.account,a.session,repeat('f',64)) THEN RAISE EXCEPTION 'wrong digest'; END IF;
 IF pg_temp.claim_exact_ask_slot(rid,a.slot,a.account,'00000000-0000-4000-8000-000000000099',a.sha) THEN RAISE EXCEPTION 'wrong session'; END IF;
 IF pg_temp.claim_exact_ask_slot(rid,a.slot,'00000000-0000-4000-8000-000000000099',a.session,a.sha) THEN RAISE EXCEPTION 'wrong account'; END IF;
 UPDATE pg_temp.ask_provider_run SET opened_at=clock_timestamp()-interval '2 minutes',closes_at=clock_timestamp()-interval '1 minute' WHERE id=rid;
 IF pg_temp.claim_exact_ask_slot(rid,a.slot,a.account,a.session,a.sha) THEN RAISE EXCEPTION 'expired accepted'; END IF;
 UPDATE pg_temp.ask_provider_run SET opened_at=clock_timestamp()-interval '1 second',closes_at=clock_timestamp()+interval '20 minutes' WHERE id=rid;
 UPDATE pg_temp.ask_provider_run SET reserved_micros=249999 WHERE id=rid;
 IF pg_temp.claim_exact_ask_slot(rid,a.slot,a.account,a.session,a.sha) THEN RAISE EXCEPTION 'budget exceeded'; END IF;
 UPDATE pg_temp.ask_provider_run SET reserved_micros=0 WHERE id=rid;
 FOR t IN SELECT * FROM pg_temp.ask_provider_slot ORDER BY slot LOOP
  IF NOT pg_temp.claim_exact_ask_slot(rid,t.slot,t.account,t.session,t.sha) THEN RAISE EXCEPTION 'exact slot refused'; END IF;
  n:=n+1;
  IF pg_temp.claim_exact_ask_slot(rid,t.slot,t.account,t.session,t.sha) THEN RAISE EXCEPTION 'replay'; END IF;
 END LOOP;
 IF n<>4 OR pg_temp.claim_exact_ask_slot(rid,'ninth',a.account,a.session,a.sha) THEN RAISE EXCEPTION 'slot cap'; END IF;
 IF (SELECT reserved_micros FROM pg_temp.ask_provider_run WHERE id=rid)<>48153 THEN RAISE EXCEPTION 'reservation mismatch'; END IF;
 UPDATE pg_temp.ask_provider_run SET approved=false WHERE id=rid;
END $$;
SELECT used_calls,reserved_micros,approved,(SELECT count(*) FROM ask_provider_slot WHERE claimed_at IS NOT NULL) claimed FROM ask_provider_run;
ROLLBACK;
