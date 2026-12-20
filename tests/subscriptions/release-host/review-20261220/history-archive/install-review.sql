-- STAGING V2 ONLY. Review reproduction, not an authorized deployment.
begin;
set local lock_timeout='1s';
set local statement_timeout='10s';
create schema billing_history_audit;
revoke all on schema billing_history_audit from public,anon,authenticated,service_role;
create function billing_history_audit.snapshot() returns jsonb language sql stable security invoker set search_path='' as $snapshot$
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
revoke all on function billing_history_audit.snapshot() from public,anon,authenticated,service_role;
-- Review-only core. Not an Apple verifier; accepts ONLY a trusted, post-verification operator batch.
create table billing_history_audit.verified_periods(
  transaction_id text primary key check(transaction_id ~ '^[1-9][0-9]{0,29}$'),
  original_id text not null check(original_id ~ '^[1-9][0-9]{0,29}$'),
  account_id uuid not null,
  notification_id uuid not null unique,
  product_id text not null check(product_id='com.rfgforge.solapath.family.monthly'),
  purchase_ms bigint not null,
  expiry_ms bigint not null check(expiry_ms-purchase_ms=1800000),
  signed_ms bigint not null check(signed_ms>=purchase_ms),
  proof_sha256 text not null unique check(proof_sha256 ~ '^[0-9a-f]{64}$'),
  archived_at timestamptz not null default statement_timestamp(),
  unique(original_id,purchase_ms)
);
alter table billing_history_audit.verified_periods enable row level security;
revoke all on billing_history_audit.verified_periods from public,anon,authenticated,service_role;

create function billing_history_audit.archive_verified_batch(expected jsonb, proofs jsonb)
returns integer language plpgsql security invoker set search_path='' as $fn$
declare
  actual jsonb;
  now_ms bigint := floor(extract(epoch from clock_timestamp())*1000)::bigint;
  target_count integer;
  expected_count integer;
  inserted integer;
begin
  -- Operator-only. Never expose this function through the public API.
  if current_user <> 'postgres' then raise exception 'archive_operator_required'; end if;
  if not pg_try_advisory_xact_lock(732604,1701) then raise exception 'archive_busy'; end if;
  lock table billing_candidate.customer_sandbox_receipts,billing_candidate.notification_inbox,
    billing_candidate.sandbox_retry_evidence,billing_candidate.staging_sandbox_membership_fixture,
    billing_candidate.purchase_binding_config,billing_candidate.feature_enforcement_config,
    billing_candidate.grace_config,billing_candidate.customer_sandbox_window,auth.users
    in share mode nowait;
  lock table billing_history_audit.verified_periods in share row exclusive mode nowait;
  actual := billing_history_audit.snapshot();
  if expected is null or actual is null or jsonb_typeof(expected) <> 'object'
     or actual - 'checkedAt' is distinct from expected - 'checkedAt'
     or (expected->>'checkedAt' ~ '^[0-9]{13}$') is distinct from true
     or (expected->>'checkedAt')::bigint not between now_ms-60000 and now_ms
     or actual->>'project' is distinct from 'axlfbhiedcrefyffmfvs'
     or actual->'fixtureCount' is distinct from '1'::jsonb
     or actual->'fixtureMarked' is distinct from 'true'::jsonb
     or actual->'release' is distinct from 'false'::jsonb
     or actual->'binding' is distinct from 'false'::jsonb
     or actual->'enforcement' is distinct from 'false'::jsonb
     or actual->'grace' is distinct from 'false'::jsonb
     or actual->'windows' is distinct from '0'::jsonb
     or actual->'crossAccountSeries' is distinct from '0'::jsonb
     or jsonb_typeof(proofs) is distinct from 'array'
  then raise exception 'archive_scope_or_snapshot_changed'; end if;
  expected_count := jsonb_array_length(proofs);
  if expected_count not between 1 and 12 then raise exception 'archive_batch_size'; end if;
  if jsonb_typeof(actual->'receipts') is distinct from 'array'
     or jsonb_typeof(actual->'notices') is distinct from 'array'
     or jsonb_array_length(actual->'receipts') not between 2 and 1000
     or jsonb_array_length(actual->'notices') not between 1 and 1000 then raise exception 'archive_snapshot_shape'; end if;

  -- Independently derive exactly the bounded whole-period gaps, with no entitlement writes.
  with r as (
    select * from jsonb_to_recordset(actual->'receipts') as x(
      transaction text, original text, account uuid, product text, purchase bigint, expiry bigint, signed bigint, invalidated boolean)
  ), n as (
    select * from jsonb_to_recordset(actual->'notices') as x(
      notification uuid, transaction text, original text, environment text, signed bigint, type text, kind text, phase text)
  ), ordered as (
    select *,lead(purchase) over(order by purchase) next_purchase,
      lead(expiry) over(order by purchase) next_expiry,lead(invalidated) over(order by purchase) next_invalidated from r
  ), missing as (
    select * from n where type in ('SUBSCRIBED','DID_RENEW') and not exists(select from r where r.transaction=n.transaction)
  ), gaps as (
    select g as purchase, g+1800000 as expiry
    from ordered cross join lateral generate_series(expiry,least(next_purchase-1800000,expiry+41400000),1800000) g
    where not invalidated and not next_invalidated and next_purchase-expiry between 1800000 and 43200000
      and expiry-purchase=1800000 and next_expiry-next_purchase=1800000 and (next_purchase-expiry)%1800000=0
  ), targets as (
    select m.*,g.purchase,g.expiry from missing m join gaps g on m.signed between g.purchase-90000 and g.purchase
    where m.type='DID_RENEW' and m.kind='reconcile' and m.phase is null and m.environment='Sandbox'
      and (select count(*) from n nn where nn.transaction=m.transaction)=1
  ), p as (
    select * from jsonb_to_recordset(proofs) as x(transaction text,original text,account uuid,product text,
      notification uuid,purchase bigint,expiry bigint,signed bigint,"proofSha256" text)
  ), latest as (select * from r order by purchase desc limit 1)
  select case when
    (select count(*) from missing)=expected_count
    and (select count(*) from gaps)=expected_count
    and (select count(*) from targets)=expected_count
    and (select count(distinct purchase) from targets)=expected_count
    and (select count(distinct transaction) from targets)=expected_count
    and (select count(distinct transaction) from p)=expected_count
    and (select count(distinct "proofSha256") from p)=expected_count
    and (select count(distinct original) from r)=1
    and (select count(distinct transaction) from r)=(select count(*) from r)
    and (select count(distinct notification) from n)=(select count(*) from n)
    and (select count(*) from r where not invalidated and purchase<=now_ms and expiry>now_ms)=1
    and exists(select from latest where not invalidated and purchase<=now_ms and expiry>now_ms)
    and not exists(select from ordered where expiry>next_purchase)
    and not exists(select from r where account::text is distinct from actual->>'account'
      or product is distinct from 'com.rfgforge.solapath.family.monthly' or expiry<=purchase
      or purchase>now_ms or signed>now_ms+60000 or invalidated is null)
    and not exists(select from n where environment is distinct from 'Sandbox'
      or original is distinct from (select original from latest) or signed>now_ms+60000)
    and not exists(select from n,latest l where
      (n.transaction=l.transaction and n.type in ('REFUND','REVOKE','EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED'))
      or (n.transaction<>l.transaction and n.signed>=l.purchase and n.type in ('SUBSCRIBED','EXPIRED','REVOKE')))
    and not exists(select from p where account::text is distinct from actual->>'account'
       or original is distinct from (select original from latest)
       or product is distinct from 'com.rfgforge.solapath.family.monthly'
       or signed is null or signed<purchase or signed>now_ms+60000
       or "proofSha256" is null or "proofSha256" !~ '^[0-9a-f]{64}$'
       or expiry>(select purchase from latest)
       or not exists(select from targets t where t.transaction=p.transaction and t.original=p.original
          and t.notification=p.notification and t.purchase=p.purchase and t.expiry=p.expiry))
    then expected_count else 0 end into target_count;
  if target_count <> expected_count then raise exception 'archive_evidence_mismatch'; end if;
  -- No conflict handling or update: a duplicate fails and rolls back the whole transaction.
  insert into billing_history_audit.verified_periods(transaction_id,original_id,account_id,product_id,notification_id,
    purchase_ms,expiry_ms,signed_ms,proof_sha256)
  select transaction,original,account,product,notification,purchase,expiry,signed,"proofSha256"
  from jsonb_to_recordset(proofs) as x(transaction text,original text,account uuid,product text,notification uuid,
    purchase bigint,expiry bigint,signed bigint,"proofSha256" text);
  get diagnostics inserted=row_count;
  if inserted<>expected_count then raise exception 'archive_incomplete'; end if;
  return inserted;
end
$fn$;
revoke all on function billing_history_audit.archive_verified_batch(jsonb,jsonb) from public,anon,authenticated,service_role;

rollback;
