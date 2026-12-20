-- Regular app Build 363 isolated Sandbox fixture, not the Staging app claim store.
-- Observation only. A notification alone never creates a paid entitlement.
begin read only;
with clock as (
  select statement_timestamp() checked_at
), fixture as (
  select f.account_id,u.raw_app_meta_data->>'solapath_fixture'='staging-family-expiry-v1' marked
  from billing_candidate.staging_sandbox_membership_fixture f join auth.users u on u.id=f.account_id
  where f.singleton
), raw_receipts as (
  select r.* from billing_candidate.customer_sandbox_receipts r join fixture f using(account_id) cross join clock c
  where r.product_id='com.rfgforge.solapath.family.monthly' and r.recorded_at<=c.checked_at
), raw_notices as (
  select i.transaction_id,i.original_transaction_id,i.environment,i.notification_type,i.kind,i.signed_at,i.received_at,d.phase
  from billing_candidate.notification_inbox i left join billing_candidate.sandbox_retry_evidence d using(environment,notification_id) cross join clock c
  where i.received_at<=c.checked_at and exists(select from raw_receipts r where r.original_id=i.original_transaction_id or r.transaction_id=i.transaction_id)
), scope as (
  select ((select count(*) from fixture where marked)=1
      and (select count(*) from billing_candidate.staging_sandbox_membership_fixture where singleton)=1
      and not exists(select from billing_candidate.customer_sandbox_window)
      and billing_candidate.release_enabled() is false
      and (select enabled from billing_candidate.purchase_binding_config where singleton) is false
      and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
      and (select enabled from billing_candidate.grace_config where singleton) is false
      and not exists(select from billing_candidate.customer_sandbox_receipts other where exists(
        select from raw_receipts r where r.original_id=other.original_id and
         (r.account_id<>other.account_id or r.product_id<>other.product_id)))
      and not exists(select from raw_notices n where n.environment<>'Sandbox' or not exists(
        select from raw_receipts r where r.original_id=n.original_transaction_id))) verified
),
-- CORE START
latest as (
  select * from raw_receipts order by purchased_at desc,signed_at desc,transaction_id desc limit 1
), ordinary as (
  select n.* from raw_notices n where n.environment='Sandbox' and n.kind='reconcile'
    and n.notification_type in ('DID_RENEW','SUBSCRIBED') and n.phase is null
), pending as (
  select o.* from ordinary o where not exists(select from raw_receipts r where r.transaction_id=o.transaction_id
    and r.original_id=o.original_transaction_id)
), period as (
  select c.checked_at,l.transaction_id,l.original_id,l.purchased_at,l.expires_at,l.recorded_at,l.invalidated,
   (select count(*) from ordinary o where o.transaction_id=l.transaction_id and o.original_transaction_id=l.original_id) paired,
   (select min(received_at) from ordinary o where o.transaction_id=l.transaction_id and o.original_transaction_id=l.original_id) notice_received_at,
   exists(select from raw_notices n where n.original_transaction_id=l.original_id and (
       (n.transaction_id=l.transaction_id and n.notification_type in ('REFUND','REFUND_REVERSED','REVOKE','EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED'))
       or (n.transaction_id is distinct from l.transaction_id and n.signed_at>=l.purchased_at and n.notification_type in ('SUBSCRIBED','EXPIRED','REVOKE'))
   )) conflict
  from clock c left join latest l on true
), facts as (
  select p.*,s.verified,
    (select count(*) from raw_receipts) receipts,
    (select count(distinct original_id) from raw_receipts) series,
    (select count(*) from raw_receipts r where not r.invalidated and r.purchased_at<=p.checked_at and r.expires_at>p.checked_at) active_receipts,
    (select count(*) from pending n where n.signed_at<p.purchased_at) historical_notices_awaiting_receipt,
    (select count(*) from pending n where n.signed_at>=p.purchased_at) recent_notices_awaiting_receipt,
    (select min(received_at) from pending n where n.signed_at>=p.purchased_at) recent_notice_received_at,
    (select count(*) from pending n where n.signed_at>=p.purchased_at and n.signed_at between p.expires_at-interval '90 seconds' and p.expires_at+interval '90 seconds'
      and n.notification_type='DID_RENEW' and n.original_transaction_id=p.original_id
      and (select count(*) from raw_notices x where x.transaction_id=n.transaction_id)=1) exact_ordinary_boundary_candidates,
    exists(select from raw_receipts x join raw_receipts y on x.transaction_id<>y.transaction_id and x.original_id=y.original_id
      and x.purchased_at<y.expires_at and y.purchased_at<x.expires_at) overlapping_receipts
  from period p cross join scope s
), classified as (
 select *,case
  when verified is not true then 'SCOPE_MISMATCH'
  when receipts=0 then 'SIGNED_FIXTURE_REQUIRED'
  when series<>1 or overlapping_receipts or active_receipts>1 then 'REVIEW_SCOPE_OR_PERIOD_CONFLICT'
  when invalidated is not false or conflict then 'REVIEW_LIFECYCLE_EVENT'
  when purchased_at>checked_at or paired<>1 then 'REVIEW_RECEIPT_OR_NOTICE'
  when active_receipts=1 and recent_notices_awaiting_receipt=0 then 'CURRENT_RECEIPT_MATCHED'
  when recent_notices_awaiting_receipt>1 or recent_notices_awaiting_receipt<>exact_ordinary_boundary_candidates then 'REVIEW_UNMATCHED_RECENT_NOTICE'
  when active_receipts=1 and recent_notices_awaiting_receipt=1 then 'NEXT_BOUNDARY_NOTICE_RECEIVED'
  when active_receipts=0 and recent_notices_awaiting_receipt=1 and checked_at>=expires_at+interval '2 minutes' then 'CURRENT_RECEIPT_OVERDUE'
  when active_receipts=0 and recent_notices_awaiting_receipt=1 then 'CURRENT_RECEIPT_AWAITING'
  else 'NO_CURRENT_RECEIPT_NO_ORDINARY_SUCCESSOR'
 end status
 from facts
)
select jsonb_build_object('checked_at',checked_at,'status',status,
 'scope_verified',verified,'recorded_receipts',receipts,'current_receipts',active_receipts,
 'historical_notices_awaiting_receipt',historical_notices_awaiting_receipt,
 'recent_notices_awaiting_receipt',recent_notices_awaiting_receipt,
 'latest_paid_end',expires_at,'latest_recorded_at',recorded_at,
 'latest_notice_received_at',notice_received_at,
 'recent_notice_received_at',recent_notice_received_at,
 'latest_notice_to_receipt_seconds',case when paired=1 then round(extract(epoch from recorded_at-notice_received_at)) end,
 'latest_post_boundary_recording_delay_seconds',case when paired=1 then greatest(0,round(extract(epoch from recorded_at-purchased_at))) end
) regular_sandbox_renewal_watch from classified;
-- CORE END
rollback;
