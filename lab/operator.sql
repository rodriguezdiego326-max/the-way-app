\set ON_ERROR_STOP on
DO $$ BEGIN IF current_database()<>'solapath_multilineage_lab' THEN RAISE EXCEPTION 'disposable lab required'; END IF; END $$;
\ir schema.sql
-- Schema-shaped review candidate. Only the private operator may construct proposals.
-- PostgreSQL validates normalized evidence; it cannot authenticate Apple signatures.
CREATE FUNCTION billing_candidate.ml_ms(t timestamptz) RETURNS bigint
LANGUAGE sql IMMUTABLE STRICT SECURITY INVOKER SET search_path='' AS $$
 SELECT floor(extract(epoch FROM t)*1000)::bigint
$$;
CREATE FUNCTION billing_candidate.ml_snapshot(p_session uuid) RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path='' SET timezone='UTC' AS $$
WITH f AS (SELECT * FROM billing_candidate.staging_sandbox_membership_fixture WHERE singleton),
 r AS (SELECT x.* FROM billing_candidate.customer_sandbox_receipts x
       WHERE x.account_id=(SELECT account_id FROM f)
       OR x.original_id IN (SELECT old_original FROM billing_candidate.multilineage_review_policy UNION SELECT new_original FROM billing_candidate.multilineage_review_policy)),
 s0 AS (SELECT i.* FROM billing_candidate.notification_inbox i
        WHERE EXISTS(SELECT 1 FROM r WHERE r.original_id=i.original_transaction_id OR r.transaction_id=i.transaction_id)),
 s AS (SELECT i.* FROM billing_candidate.notification_inbox i
       WHERE EXISTS(SELECT 1 FROM s0 WHERE s0.environment=i.environment AND s0.notification_id=i.notification_id
         OR s0.transaction_id IS NOT NULL AND s0.transaction_id=i.transaction_id)),
 d AS (SELECT e.* FROM billing_candidate.sandbox_retry_evidence e JOIN s USING(environment,notification_id)),
 g AS (SELECT e.* FROM billing_candidate.sandbox_family_grace e
       WHERE EXISTS(SELECT 1 FROM s WHERE s.environment=e.environment AND s.notification_id=e.notification_id)
          OR EXISTS(SELECT 1 FROM r WHERE r.transaction_id=e.transaction_id))
SELECT jsonb_build_object('checkedAt',billing_candidate.ml_ms(clock_timestamp()),
 'fixtureCount',(SELECT count(*) FROM f),'fixture',(SELECT to_jsonb(f) FROM f),
 'account',(SELECT account_id FROM f),'user',(SELECT jsonb_build_object('id',u.id,'marker',u.raw_app_meta_data->>'solapath_fixture','deleted_at',u.deleted_at,'banned_until',u.banned_until)
   FROM auth.users u JOIN f ON u.id=f.account_id),
 'session',(SELECT jsonb_build_object('id',id,'user_id',user_id,'not_after',not_after) FROM auth.sessions WHERE id=p_session),
 'sessionValid',billing_candidate.check_active_session((SELECT account_id FROM f),p_session),
 'release',billing_candidate.release_enabled(),
 'binding',(SELECT to_jsonb(x) FROM billing_candidate.purchase_binding_config x WHERE singleton),
 'enforcement',(SELECT to_jsonb(x) FROM billing_candidate.feature_enforcement_config x WHERE singleton),
 'grace',(SELECT to_jsonb(x) FROM billing_candidate.grace_config x WHERE singleton),
 'windows',COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY singleton) FROM billing_candidate.customer_sandbox_window x),'[]'::jsonb),
 'policy',(SELECT to_jsonb(x) FROM billing_candidate.multilineage_review_policy x WHERE singleton),
 'receipts',COALESCE((SELECT jsonb_agg(to_jsonb(r) ORDER BY purchased_at,transaction_id) FROM r),'[]'::jsonb),
 'notices',COALESCE((SELECT jsonb_agg(to_jsonb(s) ORDER BY environment,notification_id) FROM s),'[]'::jsonb),
 'retryEvidence',COALESCE((SELECT jsonb_agg(to_jsonb(d) ORDER BY environment,notification_id) FROM d),'[]'::jsonb),
 'graceEvidence',COALESCE((SELECT jsonb_agg(to_jsonb(g) ORDER BY environment,notification_id) FROM g),'[]'::jsonb));
$$;
-- Freeze immutable historical evidence, including microseconds. Queue-only lifecycle
-- metadata remains in the exact full snapshot but is not an archive receipt.
CREATE FUNCTION billing_candidate.ml_old_frozen(a jsonb,old_o text) RETURNS jsonb
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object(
  'receipts',COALESCE((SELECT jsonb_agg(v ORDER BY v->>'transaction_id') FROM jsonb_array_elements(a->'receipts') v WHERE v->>'original_id'=old_o),'[]'::jsonb),
  'notices',COALESCE((SELECT jsonb_agg(v-ARRAY['state','available_at','attempts','lease_token','lease_until'] ORDER BY v->>'environment',v->>'notification_id') FROM jsonb_array_elements(a->'notices') v WHERE v->>'original_transaction_id'=old_o),'[]'::jsonb),
  'retryEvidence',COALESCE((SELECT jsonb_agg(e ORDER BY e->>'environment',e->>'notification_id') FROM jsonb_array_elements(a->'retryEvidence') e WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(a->'notices') v WHERE v->>'original_transaction_id'=old_o AND v->>'environment'=e->>'environment' AND v->>'notification_id'=e->>'notification_id')),'[]'::jsonb));
$$;
CREATE FUNCTION billing_candidate.ml_proof_ok(p jsonb,a uuid,o text,t bigint) RETURNS boolean
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT (jsonb_typeof(p)='object' AND p->>'transaction' ~ '^[1-9][0-9]{0,29}$'
  AND p->>'original'=o AND p->>'account'=a::text AND p->>'environment'='Sandbox'
  AND p->>'bundle'='com.rfgforge.solapath' AND p->>'product'='com.rfgforge.solapath.family.monthly'
  AND p->>'reason'='RENEWAL' AND p->>'ownership'='PURCHASED'
  AND p->'verified'='true'::jsonb AND p->'revoked'='false'::jsonb AND p->'upgraded'='false'::jsonb
  AND jsonb_typeof(p->'purchase')='number' AND jsonb_typeof(p->'expiry')='number' AND jsonb_typeof(p->'signed')='number'
  AND (p->>'expiry')::bigint=(p->>'purchase')::bigint+1800000
  AND (p->>'purchase')::bigint<=t AND (p->>'signed')::bigint BETWEEN greatest(t-60000,(p->>'purchase')::bigint) AND t) IS TRUE
$$;
CREATE FUNCTION billing_candidate.ml_status_ok(p jsonb,a uuid,o text,code integer,t bigint) RETURNS boolean
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT (p->'code'=to_jsonb(code) AND billing_candidate.ml_proof_ok(p->'transaction',a,o,t)
  AND p->'renewal'->>'original'=o AND p->'renewal'->>'environment'='Sandbox'
  AND p->'renewal'->>'product'='com.rfgforge.solapath.family.monthly'
  AND p->'renewal'->'verified'='true'::jsonb AND p->'renewal'->'retry'='false'::jsonb
  AND p->'renewal'->'graceDeadline'='null'::jsonb
  AND jsonb_typeof(p->'renewal'->'signed')='number'
  AND (p->'renewal'->>'signed')::bigint BETWEEN t-60000 AND t) IS TRUE
$$;
CREATE FUNCTION billing_candidate.apply_multilineage_current_review(p jsonb,p_session uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path='' SET timezone='UTC' AS $fn$
DECLARE b jsonb; aft jsonb; remaining jsonb; pol billing_candidate.multilineage_review_policy%ROWTYPE;
  acct uuid; t bigint; started bigint; old_o text; new_o text; old_p jsonb; new_p jsonb; anchor_p jsonb;
  anchor billing_candidate.customer_sandbox_receipts%ROWTYPE; latest_start bigint; latest_end bigint;
  v jsonb; chain_n int; ordinal int:=0; tx text; slot bigint; notice_uuid uuid; last_p jsonb; proof jsonb;
  applied jsonb; result jsonb; written billing_candidate.customer_sandbox_receipts%ROWTYPE;
  passed_count int; new_first timestamptz;
BEGIN
 IF current_database()<>'solapath_multilineage_lab' OR current_user<>'postgres' THEN RAISE EXCEPTION 'lab_operator_required'; END IF;
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'isolation_required'; END IF;
 IF NOT pg_try_advisory_xact_lock(732604,1701) THEN RAISE EXCEPTION 'reconcile_busy'; END IF;
 LOCK TABLE billing_candidate.customer_sandbox_receipts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
 LOCK TABLE billing_candidate.notification_inbox,billing_candidate.sandbox_retry_evidence,billing_candidate.sandbox_family_grace,
   billing_candidate.staging_sandbox_membership_fixture,billing_candidate.purchase_binding_config,billing_candidate.feature_enforcement_config,
   billing_candidate.grace_config,billing_candidate.customer_sandbox_window,billing_candidate.multilineage_review_policy,auth.users,auth.sessions IN SHARE MODE NOWAIT;
 t:=billing_candidate.ml_ms(clock_timestamp());
 b:=billing_candidate.ml_snapshot(p_session);
 IF (jsonb_typeof(p)='object' AND p ?& ARRAY['snapshot','started','anchor','chain','oldStatus','newStatus','reads']
   AND (SELECT count(*) FROM jsonb_object_keys(p))=7 AND ((p->'snapshot')-'checkedAt')=(b-'checkedAt')
   AND jsonb_typeof(p->'snapshot'->'checkedAt')='number' AND jsonb_typeof(p->'started')='number'
   AND (p->>'started')::bigint BETWEEN t-60000 AND t
   AND (p->'snapshot'->>'checkedAt')::bigint BETWEEN (p->>'started')::bigint AND t) IS NOT TRUE
   THEN RAISE EXCEPTION 'snapshot_or_freshness'; END IF;
 started:=(p->>'started')::bigint;
 IF (jsonb_typeof(p->'reads')='object' AND jsonb_typeof(p->'reads'->'oldStatus')='number'
    AND jsonb_typeof(p->'reads'->'anchor')='number' AND jsonb_typeof(p->'reads'->'chainComplete')='number'
    AND jsonb_typeof(p->'reads'->'newStatus')='number' AND (p->'reads'->>'oldStatus')::bigint>=started
    AND (p->'reads'->>'anchor')::bigint>=(p->'reads'->>'oldStatus')::bigint
    AND (p->'reads'->>'chainComplete')::bigint>=(p->'reads'->>'anchor')::bigint
    AND (p->'reads'->>'newStatus')::bigint>=(p->'reads'->>'chainComplete')::bigint
    AND (p->'snapshot'->>'checkedAt')::bigint>=(p->'reads'->>'newStatus')::bigint) IS NOT TRUE
 THEN RAISE EXCEPTION 'read_order'; END IF;
 SELECT * INTO STRICT pol FROM billing_candidate.multilineage_review_policy WHERE singleton;
 acct:=pol.account_id;old_o:=pol.old_original;new_o:=pol.new_original;
 IF (b->'fixtureCount'='1'::jsonb AND b->>'account'=acct::text AND b->'user'->>'marker'='staging-family-expiry-v1'
   AND b->'sessionValid'='true'::jsonb AND (b->'session'->'not_after'='null'::jsonb OR (b->'session'->>'not_after')::timestamptz>clock_timestamp()) AND b->'release'='false'::jsonb
   AND b->'binding'->'enabled'='false'::jsonb AND b->'enforcement'->'enabled'='false'::jsonb AND b->'grace'->'enabled'='false'::jsonb
   AND b->'windows'='[]'::jsonb AND b->'graceEvidence'='[]'::jsonb
   AND old_o ~ '^[1-9][0-9]{0,29}$' AND new_o ~ '^[1-9][0-9]{0,29}$' AND old_o<>new_o
   AND jsonb_array_length(b->'receipts') BETWEEN 28 AND 1000 AND jsonb_array_length(b->'notices') BETWEEN 8 AND 1000) IS NOT TRUE
   THEN RAISE EXCEPTION 'scope_or_controls'; END IF;
 IF billing_candidate.ml_old_frozen(b,old_o) IS DISTINCT FROM pol.frozen OR
   (SELECT count(*) FROM jsonb_array_elements(b->'receipts') x WHERE x->>'original_id'=old_o)<>27
   OR (SELECT count(*) FROM jsonb_array_elements(b->'notices') x WHERE x->>'original_transaction_id'=old_o
        AND x->>'notification_type' IN ('DID_RENEW','SUBSCRIBED') AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(b->'receipts') r WHERE r->>'transaction_id'=x->>'transaction_id'))<>6
   OR (SELECT count(*) FROM jsonb_array_elements(b->'notices') x WHERE x->>'original_transaction_id'=old_o AND x->>'notification_type'='EXPIRED')<>1
   OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(b->'notices') x WHERE x->>'original_transaction_id'=old_o AND x->>'notification_type'='EXPIRED' AND x->>'transaction_id'=pol.old_terminal_tx)
   THEN RAISE EXCEPTION 'frozen_history_changed'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(b->'receipts') x WHERE
   (x->>'account_id'=acct::text AND x->>'product_id'='com.rfgforge.solapath.family.monthly' AND x->>'original_id' IN(old_o,new_o)
    AND x->>'transaction_id' ~ '^[1-9][0-9]{0,29}$' AND (x->>'purchased_at')::timestamptz<(x->>'expires_at')::timestamptz
    AND billing_candidate.ml_ms((x->>'purchased_at')::timestamptz)<=t AND (x->>'signed_at')::timestamptz>=(x->>'purchased_at')::timestamptz
    AND billing_candidate.ml_ms((x->>'signed_at')::timestamptz)<=t) IS NOT TRUE)
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(b->'notices') x WHERE
   (x->>'environment'='Sandbox' AND x->>'original_transaction_id' IN(old_o,new_o) AND x->>'transaction_id' ~ '^[1-9][0-9]{0,29}$'
    AND (x->>'received_at')::timestamptz>=(x->>'signed_at')::timestamptz AND billing_candidate.ml_ms((x->>'received_at')::timestamptz)<=t) IS NOT TRUE)
 THEN RAISE EXCEPTION 'foreign_or_alien'; END IF;
 IF EXISTS(SELECT 1 FROM billing_candidate.customer_sandbox_receipts r WHERE r.account_id=acct AND NOT r.invalidated AND r.expires_at>clock_timestamp())
 OR EXISTS(SELECT 1 FROM billing_candidate.customer_sandbox_receipts r JOIN billing_candidate.customer_sandbox_receipts z ON r.transaction_id<z.transaction_id
   AND r.account_id=acct AND z.account_id=acct AND r.purchased_at<z.expires_at AND z.purchased_at<r.expires_at)
 THEN RAISE EXCEPTION 'active_or_overlap'; END IF;
 SELECT min(purchased_at) INTO new_first FROM billing_candidate.customer_sandbox_receipts WHERE account_id=acct AND original_id=new_o;
 SELECT * INTO anchor FROM billing_candidate.customer_sandbox_receipts WHERE account_id=acct AND original_id=new_o ORDER BY purchased_at DESC,transaction_id DESC LIMIT 1;
 IF anchor.transaction_id IS NULL OR anchor.invalidated OR anchor.expires_at>clock_timestamp() OR anchor.expires_at<>anchor.purchased_at+interval '30 minutes'
 OR EXISTS(SELECT 1 FROM billing_candidate.customer_sandbox_receipts r WHERE r.account_id=acct AND r.original_id=old_o AND r.expires_at>new_first)
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(b->'notices') x WHERE x->>'original_transaction_id'=old_o AND (x->>'signed_at')::timestamptz>=new_first)
 THEN RAISE EXCEPTION 'anchor_or_old_boundary'; END IF;
 latest_start:=billing_candidate.ml_ms(anchor.purchased_at);latest_end:=billing_candidate.ml_ms(anchor.expires_at);
 old_p:=p->'oldStatus'->'transaction';new_p:=p->'newStatus'->'transaction';anchor_p:=p->'anchor';
 IF (billing_candidate.ml_status_ok(p->'oldStatus',acct,old_o,2,t) AND old_p->>'transaction'=pol.old_terminal_tx
   AND (old_p->>'expiry')::bigint<=billing_candidate.ml_ms(new_first)
   AND (old_p->>'expiry')::bigint>=(SELECT max(billing_candidate.ml_ms(r.expires_at)) FROM billing_candidate.customer_sandbox_receipts r WHERE r.account_id=acct AND r.original_id=old_o)
   AND billing_candidate.ml_proof_ok(anchor_p,acct,new_o,t) AND anchor_p->>'transaction'=anchor.transaction_id
   AND (anchor_p->>'purchase')::bigint=latest_start AND (anchor_p->>'expiry')::bigint=latest_end
   AND (SELECT count(*) FROM billing_candidate.notification_inbox i WHERE i.environment='Sandbox' AND i.original_transaction_id=new_o AND i.transaction_id=anchor.transaction_id AND i.notification_type IN ('DID_RENEW','SUBSCRIBED'))=1) IS NOT TRUE
 THEN RAISE EXCEPTION 'terminal_or_anchor_proof'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(b->'notices') x WHERE x->>'original_transaction_id'=new_o AND
   x->>'notification_type' IN('REFUND','REFUND_REVERSED','REVOKE','EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED','SUBSCRIBED') AND
   (x->>'transaction_id'=anchor.transaction_id OR (x->>'signed_at')::timestamptz>=anchor.purchased_at))
 THEN RAISE EXCEPTION 'adverse_event'; END IF;
 IF jsonb_typeof(p->'chain') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'chain_shape'; END IF;
 chain_n:=jsonb_array_length(p->'chain');
 IF chain_n NOT BETWEEN 1 AND 12 OR
   (SELECT count(*) FROM jsonb_array_elements(b->'notices') x WHERE x->>'original_transaction_id'=new_o AND x->>'notification_type' IN('DID_RENEW','SUBSCRIBED')
   AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(b->'receipts') r WHERE r->>'transaction_id'=x->>'transaction_id'))<>chain_n
 THEN RAISE EXCEPTION 'chain_shape'; END IF;
 FOR v IN SELECT value FROM jsonb_array_elements(p->'chain') LOOP
   slot:=latest_end+ordinal*1800000;tx:=v->>'transaction';notice_uuid:=(v->>'notification')::uuid;
   IF (billing_candidate.ml_proof_ok(v,acct,new_o,t) AND (v->>'purchase')::bigint=slot AND (v->>'expiry')::bigint=slot+1800000
       AND NOT EXISTS(SELECT 1 FROM billing_candidate.customer_sandbox_receipts WHERE transaction_id=tx)
       AND (SELECT count(*) FROM billing_candidate.notification_inbox WHERE transaction_id=tx)=1
       AND EXISTS(SELECT 1 FROM billing_candidate.notification_inbox i WHERE i.environment='Sandbox' AND i.notification_id=notice_uuid
         AND i.transaction_id=tx AND i.original_transaction_id=new_o AND i.notification_type='DID_RENEW' AND i.kind='reconcile'
         AND billing_candidate.ml_ms(i.signed_at) BETWEEN slot-90000 AND slot
         AND NOT EXISTS(SELECT 1 FROM billing_candidate.sandbox_retry_evidence e WHERE e.environment=i.environment AND e.notification_id=i.notification_id))) IS NOT TRUE
    THEN RAISE EXCEPTION 'chain_conflict'; END IF;
   ordinal:=ordinal+1;last_p:=v;
 END LOOP;
 IF (billing_candidate.ml_status_ok(p->'newStatus',acct,new_o,1,t)
   AND new_p->>'transaction'=last_p->>'transaction' AND new_p->'purchase'=last_p->'purchase' AND new_p->'expiry'=last_p->'expiry'
   AND (last_p->>'purchase')::bigint<=t AND (last_p->>'expiry')::bigint>t) IS NOT TRUE THEN RAISE EXCEPTION 'fresh_current_status'; END IF;
 -- Writer receives only the latest verified ordinary paid receipt. The previous
 -- elapsed successors and all frozen old lineage data remain evidence-only.
 proof:=jsonb_build_object('environment','Sandbox','bundleId','com.rfgforge.solapath','account',acct,'product','com.rfgforge.solapath.family.monthly','original',new_o,
   'transaction',last_p->>'transaction','purchased',to_timestamp((last_p->>'purchase')::bigint/1000.0),'expires',to_timestamp((last_p->>'expiry')::bigint/1000.0),
   'signed',to_timestamp((new_p->>'signed')::bigint/1000.0),'invalidated',false);
 IF (billing_candidate.customer_sandbox(acct,p_session,NULL) @> '{"status":"available","plan":"free","checkoutEnabled":false}'::jsonb) IS NOT TRUE
 THEN RAISE EXCEPTION 'writer_baseline'; END IF;
 applied:=billing_candidate.customer_sandbox(acct,p_session,proof);
 result:=billing_candidate.customer_sandbox(acct,p_session,NULL);
 aft:=billing_candidate.ml_snapshot(p_session);
 SELECT COALESCE(jsonb_agg(x ORDER BY (x->>'purchased_at')::timestamptz,x->>'transaction_id'),'[]'::jsonb) INTO remaining
  FROM jsonb_array_elements(aft->'receipts') x WHERE x->>'transaction_id'<>proof->>'transaction';
 SELECT * INTO written FROM billing_candidate.customer_sandbox_receipts WHERE transaction_id=proof->>'transaction';
 IF (applied->>'status'='recorded' AND result @> '{"status":"available","plan":"family","checkoutEnabled":false}'::jsonb
   AND (result->>'expiresAt')::timestamptz=(proof->>'expires')::timestamptz
   AND written.transaction_id=proof->>'transaction' AND written.account_id=acct AND written.original_id=new_o
   AND written.product_id=proof->>'product' AND NOT written.invalidated AND written.purchased_at=(proof->>'purchased')::timestamptz
   AND written.expires_at=(proof->>'expires')::timestamptz AND written.signed_at=(proof->>'signed')::timestamptz
   AND billing_candidate.ml_ms(written.recorded_at)>=t AND written.recorded_at<=clock_timestamp()
   AND remaining=b->'receipts' AND jsonb_array_length(aft->'receipts')=jsonb_array_length(b->'receipts')+1
   AND aft-ARRAY['checkedAt','receipts']=b-ARRAY['checkedAt','receipts']
   AND billing_candidate.ml_old_frozen(aft,old_o)=pol.frozen
   AND written.expires_at>clock_timestamp() AND billing_candidate.ml_ms(clock_timestamp())-started<=60000
   AND billing_candidate.check_active_session(acct,p_session) AND (aft->'session'->'not_after'='null'::jsonb OR (aft->'session'->>'not_after')::timestamptz>clock_timestamp())) IS NOT TRUE THEN RAISE EXCEPTION 'writer_postcondition'; END IF;
 RETURN jsonb_build_object('status','review_current_only','inserted',1,'historical_inserted',0,'distribution_allowed',false);
END $fn$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA billing_candidate FROM PUBLIC,anon,authenticated,service_role;
GRANT USAGE ON SCHEMA billing_candidate TO anon,authenticated,service_role;
\ir fixture.sql
