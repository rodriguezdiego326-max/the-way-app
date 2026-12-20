-- Private operator input: do not print or upload this raw result.
-- Run only on the pinned Staging V2 connection in a read-only transaction.
begin read only;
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
rollback;
