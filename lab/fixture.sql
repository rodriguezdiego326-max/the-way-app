-- All identifiers and periods below are generated for disposable lab only.
CREATE FUNCTION billing_candidate.ml_lab_reset() RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path='' SET timezone='UTC' AS $$
DECLARE edge timestamptz:=date_trunc('milliseconds',clock_timestamp())-interval '65 minutes';
 first_new timestamptz:=edge-interval '120 minutes'; old_end timestamptz:=first_new-interval '240 minutes';
 acct uuid:='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; ses uuid:='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
BEGIN
 TRUNCATE billing_candidate.customer_sandbox_receipts,billing_candidate.notification_inbox,billing_candidate.sandbox_retry_evidence,
  billing_candidate.sandbox_family_grace,billing_candidate.customer_sandbox_window,billing_candidate.staging_sandbox_membership_fixture,
  billing_candidate.purchase_binding_config,billing_candidate.feature_enforcement_config,billing_candidate.grace_config,billing_candidate.multilineage_review_policy,auth.users,auth.sessions;
 INSERT INTO auth.users VALUES(acct,'{"solapath_fixture":"staging-family-expiry-v1"}',NULL,NULL);
 INSERT INTO auth.sessions VALUES(ses,acct,clock_timestamp()+interval '20 minutes');
 INSERT INTO billing_candidate.staging_sandbox_membership_fixture VALUES(true,acct,first_new-interval '1 day',NULL,clock_timestamp()+interval '1 hour',NULL,NULL,NULL);
 INSERT INTO billing_candidate.purchase_binding_config VALUES(true,false);
 INSERT INTO billing_candidate.feature_enforcement_config VALUES(true,false);
 INSERT INTO billing_candidate.grace_config VALUES(true,false,16,true);
 INSERT INTO billing_candidate.customer_sandbox_receipts
 SELECT (1000+i)::text,'100',acct,'com.rfgforge.solapath.family.monthly',old_end-(28-i)*interval '30 minutes',
  old_end-(27-i)*interval '30 minutes',old_end-(28-i)*interval '30 minutes'+interval '1 millisecond',false,
  old_end-(28-i)*interval '30 minutes'+interval '1.123456 seconds'
 FROM generate_series(1,27) i;
 INSERT INTO billing_candidate.customer_sandbox_receipts
 SELECT (2000+i)::text,'200',acct,'com.rfgforge.solapath.family.monthly',edge-(5-i)*interval '30 minutes',
  edge-(4-i)*interval '30 minutes',edge-(5-i)*interval '30 minutes'+interval '1 millisecond',false,
  edge-(5-i)*interval '30 minutes'+interval '2.123456 seconds'
 FROM generate_series(1,4) i;
 INSERT INTO billing_candidate.notification_inbox
 SELECT 'Sandbox',('00000000-0000-4000-8000-'||lpad((1100+i)::text,12,'0'))::uuid,repeat('a',64),
  old_end+(i-1)*interval '30 minutes'-interval '20 seconds','DID_RENEW','reconcile','100',(1100+i)::text,
  old_end+(i-1)*interval '30 minutes'-interval '19.123456 seconds','queued',old_end+(i-1)*interval '30 minutes',0,NULL,NULL
 FROM generate_series(1,6) i;
 INSERT INTO billing_candidate.notification_inbox VALUES('Sandbox','00000000-0000-4000-8000-000000001199',repeat('b',64),
  old_end+interval '180 minutes 1 second','EXPIRED','reconcile','100','1106',
  old_end+interval '180 minutes 1.123456 seconds','queued',old_end+interval '181 minutes',0,NULL,NULL);
 INSERT INTO billing_candidate.notification_inbox
 SELECT 'Sandbox',('00000000-0000-4000-8000-'||lpad((2000+i)::text,12,'0'))::uuid,repeat('c',64),
  edge+(i-5)*interval '30 minutes'-interval '20 seconds','DID_RENEW','reconcile','200',(2000+i)::text,
  edge+(i-5)*interval '30 minutes'-interval '19.123456 seconds','queued',edge+(i-5)*interval '30 minutes',0,NULL,NULL
 FROM generate_series(4,7) i;
 INSERT INTO billing_candidate.multilineage_review_policy VALUES(true,acct,'100','200','1106','{}');
 UPDATE billing_candidate.multilineage_review_policy SET frozen=billing_candidate.ml_old_frozen(billing_candidate.ml_snapshot(ses),'100');
END $$;
CREATE FUNCTION billing_candidate.ml_lab_proof(tx text,o text,p bigint,e bigint,t bigint) RETURNS jsonb
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('transaction',tx,'original',o,'account','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','environment','Sandbox','bundle','com.rfgforge.solapath','product','com.rfgforge.solapath.family.monthly','reason','RENEWAL','ownership','PURCHASED','verified',true,'revoked',false,'upgraded',false,'purchase',p,'expiry',e,'signed',t)
$$;
CREATE FUNCTION billing_candidate.ml_lab_status(p jsonb,o text,c int,t bigint) RETURNS jsonb
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT jsonb_build_object('transaction',p,'code',c,'renewal',jsonb_build_object('original',o,'environment','Sandbox','product','com.rfgforge.solapath.family.monthly','verified',true,'retry',false,'graceDeadline',NULL,'signed',t))
$$;
CREATE FUNCTION billing_candidate.ml_lab_proposal() RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path='' SET timezone='UTC' AS $$
DECLARE t bigint:=billing_candidate.ml_ms(clock_timestamp()); a jsonb; e bigint; old_e bigint; ap jsonb; ops jsonb; chain jsonb; current_p jsonb;
BEGIN
 SELECT billing_candidate.ml_ms(max(expires_at)) INTO e FROM billing_candidate.customer_sandbox_receipts WHERE original_id='200';
 SELECT billing_candidate.ml_ms(max(expires_at))+6*1800000::bigint INTO old_e FROM billing_candidate.customer_sandbox_receipts WHERE original_id='100';
 ap:=billing_candidate.ml_lab_proof('2004','200',e-1800000,e,t);
 ops:=billing_candidate.ml_lab_status(billing_candidate.ml_lab_proof('1106','100',old_e-1800000,old_e,t),'100',2,t);
 SELECT jsonb_agg(billing_candidate.ml_lab_proof((2004+i)::text,'200',e+(i-1)*1800000::bigint,e+i*1800000::bigint,t)
  ||jsonb_build_object('notification',('00000000-0000-4000-8000-'||lpad((2004+i)::text,12,'0'))::uuid) ORDER BY i) INTO chain FROM generate_series(1,3) i;
 current_p:=(chain->2)-'notification';
 a:=billing_candidate.ml_snapshot('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
 RETURN jsonb_build_object('snapshot',a,'started',t,'reads',jsonb_build_object('oldStatus',t,'anchor',t,'chainComplete',t,'newStatus',t),'anchor',ap,'chain',chain,'oldStatus',ops,'newStatus',billing_candidate.ml_lab_status(current_p,'200',1,t));
END $$;
REVOKE ALL ON FUNCTION billing_candidate.ml_lab_reset(),billing_candidate.ml_lab_proposal(),billing_candidate.ml_lab_proof(text,text,bigint,bigint,bigint),billing_candidate.ml_lab_status(jsonb,text,integer,bigint) FROM PUBLIC,anon,authenticated,service_role;
