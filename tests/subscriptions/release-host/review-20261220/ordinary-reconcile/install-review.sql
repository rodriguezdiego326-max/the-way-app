-- STAGING V2 review only; no authorized rollout. No public wrapper or grants.
begin;
set local lock_timeout='1s';
set local statement_timeout='10s';
create function billing_candidate.ordinary_reconcile_snapshot() returns jsonb language sql stable security invoker set search_path='' as $snapshot$
with fixture as (
 select f.account_id, u.raw_app_meta_data->>'solapath_fixture'='staging-family-expiry-v1' as marked
 from billing_candidate.staging_sandbox_membership_fixture f
 join auth.users u on u.id=f.account_id where f.singleton
), receipts as (
 select r.* from billing_candidate.customer_sandbox_receipts r join fixture f using(account_id)
 where r.product_id='com.rfgforge.solapath.family.monthly'
), signals as (
 select i.*,d.phase from billing_candidate.notification_inbox i
 left join billing_candidate.sandbox_retry_evidence d using(environment,notification_id)
 where exists(select from receipts r where r.original_id=i.original_transaction_id
   or r.transaction_id=i.transaction_id)
   or exists(select from billing_candidate.notification_inbox prior
      join receipts r on r.original_id=prior.original_transaction_id
      where prior.transaction_id=i.transaction_id)
), snapshot as (
 select jsonb_build_object(
 'project','axlfbhiedcrefyffmfvs',
 'checkedAt',floor(extract(epoch from statement_timestamp())*1000)::bigint,
 'fixtureCount',(select count(*) from billing_candidate.staging_sandbox_membership_fixture where singleton),
 'fixtureMarked',(select marked from fixture),
 'account',(select account_id from fixture),
 'release',billing_candidate.release_enabled(),
 'binding',(select enabled from billing_candidate.purchase_binding_config where singleton),
 'enforcement',(select enabled from billing_candidate.feature_enforcement_config where singleton),
 'grace',(select enabled from billing_candidate.grace_config where singleton),
 'windows',(select count(*) from billing_candidate.customer_sandbox_window),
 'crossAccountSeries',(select count(*) from billing_candidate.customer_sandbox_receipts other
   where exists(select from receipts r where r.original_id=other.original_id
      and (r.account_id<>other.account_id or r.product_id<>other.product_id))),
 'receipts',coalesce((select jsonb_agg(jsonb_build_object(
   'transaction',transaction_id,'original',original_id,'account',account_id,'product',product_id,
   'purchase',floor(extract(epoch from purchased_at)*1000)::bigint,
   'expiry',floor(extract(epoch from expires_at)*1000)::bigint,
   'signed',floor(extract(epoch from signed_at)*1000)::bigint,'invalidated',invalidated
 ) order by purchased_at,transaction_id) from receipts),'[]'::jsonb),
 'notices',coalesce((select jsonb_agg(jsonb_build_object(
   'notification',notification_id,'transaction',transaction_id,'original',original_transaction_id,
   'environment',environment,'signed',floor(extract(epoch from signed_at)*1000)::bigint,
   'type',notification_type,'kind',kind,'phase',phase
 ) order by signed_at,notification_id) from signals),'[]'::jsonb)
 ) as data
)
select data from snapshot;
$snapshot$;
revoke all on function billing_candidate.ordinary_reconcile_snapshot() from public,anon,authenticated,service_role;
-- REVIEW ONLY: trusted local/operator proposal + fresh snapshot rechecked atomically.
-- PostgreSQL cannot independently verify Apple JWS: never expose as a customer RPC.
-- Use solely with a directly verified live SDK proposal, not a log or user-supplied claim.
create function billing_candidate.apply_ordinary_current_review(p jsonb,p_session uuid)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare a jsonb; exp jsonb:=p->'expected'; c jsonb:=p->'current'; account uuid; anchor jsonb;
 now_ms bigint:=floor(extract(epoch from statement_timestamp())*1000)::bigint;
 n integer; valid integer; applied jsonb; result jsonb;
begin
 if current_user<>'postgres' then raise exception 'operator_required'; end if;
 if not pg_try_advisory_xact_lock(732604,1701) then raise exception 'reconcile_busy'; end if;
 -- LIVE_LOCKS
 lock table billing_candidate.customer_sandbox_receipts in share row exclusive mode nowait;
 lock table billing_candidate.notification_inbox,billing_candidate.sandbox_retry_evidence,
    billing_candidate.staging_sandbox_membership_fixture,billing_candidate.purchase_binding_config,
    billing_candidate.feature_enforcement_config,billing_candidate.grace_config,
    billing_candidate.customer_sandbox_window,auth.users,auth.sessions in share mode nowait;
 a:=billing_candidate.ordinary_reconcile_snapshot();
 if (p->>'scope'='isolated_staging_sandbox' and jsonb_typeof(exp)='object'
    and a-'checkedAt'=exp-'checkedAt' and a->>'project'='axlfbhiedcrefyffmfvs'
    and a->'fixtureCount'='1'::jsonb and a->'fixtureMarked'='true'::jsonb
    and a->'release'='false'::jsonb and a->'binding'='false'::jsonb
    and a->'enforcement'='false'::jsonb and a->'grace'='false'::jsonb
    and a->'windows'='0'::jsonb and a->'crossAccountSeries'='0'::jsonb
    and jsonb_typeof(p->'chain')='array' and jsonb_typeof(c)='object'
    and (exp->>'checkedAt') ~ '^[0-9]{13}$' and p->'checkedAt'=exp->'checkedAt'
    and (exp->>'checkedAt')::bigint between now_ms-60000 and now_ms
    and (p->>'statusSigned') ~ '^[0-9]{13}$' and (p->>'statusSigned')::bigint between now_ms-60000 and now_ms+60000
    and p->>'statusTransactionDigest' ~ '^[a-f0-9]{64}$' and p->>'statusRenewalDigest' ~ '^[a-f0-9]{64}$') is not true
 then raise exception 'scope_or_snapshot_changed'; end if;
 account:=(a->>'account')::uuid;
 if billing_candidate.check_active_session(account,p_session) is distinct from true then raise exception 'session_inactive'; end if;
 n:=jsonb_array_length(p->'chain');
 if n not between 1 and 12 or jsonb_array_length(a->'receipts') not between 2 and 1000
     or jsonb_array_length(a->'notices') not between 1 and 1000 then raise exception 'batch_shape'; end if;
 with r as (select * from jsonb_to_recordset(a->'receipts') as z(transaction text,original text,account uuid,product text,purchase bigint,expiry bigint,signed bigint,invalidated boolean)),
 last_r as (select * from r order by purchase desc limit 1),
 notices as (select * from jsonb_to_recordset(a->'notices') as z(notification uuid,transaction text,original text,environment text,signed bigint,type text,kind text,phase text)),
 chain as (select *,row_number() over(order by purchase) as seq from jsonb_to_recordset(p->'chain') as z(transaction text,notification uuid,purchase bigint,expiry bigint,signed bigint,digest text)),
 last_c as (select * from chain order by seq desc limit 1)
 select case when
  (select count(*) from chain)=n and (select count(distinct transaction) from chain)=n
  and (select count(distinct notification) from chain)=n and (select count(distinct purchase) from chain)=n
  and (select count(distinct digest) from chain)=n and (select count(distinct original) from r)=1
  and not exists(select from r where r.account is distinct from (a->>'account')::uuid or product is distinct from 'com.rfgforge.solapath.family.monthly' or invalidated is null or purchase>=expiry or purchase>now_ms or signed>now_ms+60000)
  and exists(select from last_r l where not l.invalidated and l.expiry<=now_ms and l.expiry-l.purchase=1800000
     and jsonb_build_object('transaction',l.transaction,'purchase',l.purchase,'expiry',l.expiry)=p->'anchor')
  and not exists(select from r x join r y on x.transaction<>y.transaction and x.purchase<y.expiry and x.expiry>y.purchase)
  and not exists(select from chain v cross join last_r l where (v.transaction ~ '^[1-9][0-9]{0,29}$' and v.notification is not null
     and v.purchase=l.expiry+(v.seq-1)*1800000 and v.expiry=v.purchase+1800000 and v.signed>=v.purchase
     and v.signed between now_ms-60000 and now_ms+60000 and v.digest ~ '^[a-f0-9]{64}$'
     and not exists(select from r where r.transaction=v.transaction)
     and (select count(*) from notices i where i.transaction=v.transaction)=1
     and exists(select from notices i where i.notification=v.notification and i.transaction=v.transaction and i.original=l.original
        and i.environment='Sandbox' and i.type='DID_RENEW' and i.kind='reconcile' and i.phase is null and i.signed between v.purchase-90000 and v.purchase)) is not true)
  and not exists(select from notices i cross join last_r l where i.environment is distinct from 'Sandbox' or i.original is distinct from l.original
    or (i.transaction=l.transaction and i.type in ('REFUND','REFUND_REVERSED','REVOKE','EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED'))
    or (i.signed>=l.purchase and i.transaction<>l.transaction and i.type in ('SUBSCRIBED','REFUND','REFUND_REVERSED','REVOKE','EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED'))
    or (i.signed>=l.expiry-90000 and i.type='DID_RENEW' and not exists(select from chain where chain.transaction=i.transaction)))
  and exists(select from last_r l cross join last_c v where v.purchase<=now_ms and v.expiry>now_ms
    and c->>'environment'='Sandbox' and c->>'bundleId'='com.rfgforge.solapath' and c->>'account'=a->>'account'
    and c->>'product'='com.rfgforge.solapath.family.monthly' and c->>'original'=l.original and c->>'transaction'=v.transaction
    and c->'invalidated'='false'::jsonb and floor(extract(epoch from (c->>'purchased')::timestamptz)*1000)::bigint=v.purchase
    and floor(extract(epoch from (c->>'expires')::timestamptz)*1000)::bigint=v.expiry
    and floor(extract(epoch from (c->>'signed')::timestamptz)*1000)::bigint between greatest(v.purchase,now_ms-60000) and now_ms+60000)
 then n else 0 end into valid;
 if valid<>n then raise exception 'proof_chain_mismatch'; end if;
 -- No historical receipt or basis change. Existing fixture-only writer independently
 -- requires active session, paused checkout and valid current receipt. Roll back
 -- if its postcondition fails. The notification/receipt locks prevent a race.
 if (billing_candidate.customer_sandbox(account,p_session,null) @> '{"status":"available","plan":"free","checkoutEnabled":false}'::jsonb) is not true then raise exception 'not_free_baseline'; end if;
 applied:=billing_candidate.customer_sandbox(account,p_session,c);
 result:=billing_candidate.customer_sandbox(account,p_session,null);
 if (applied->>'status'='recorded' and result @> '{"status":"available","plan":"family","checkoutEnabled":false}'::jsonb
      and (result->>'expiresAt')::timestamptz=(c->>'expires')::timestamptz
      and (c->>'expires')::timestamptz>clock_timestamp()
      and floor(extract(epoch from clock_timestamp())*1000)::bigint-(exp->>'checkedAt')::bigint<=60000) is not true then raise exception 'write_postcondition_failed'; end if;
 return jsonb_build_object('status','recorded_current_only','expiresAt',result->'expiresAt');
end $fn$;
revoke all on function billing_candidate.apply_ordinary_current_review(jsonb,uuid) from public,anon,authenticated,service_role;

rollback;
