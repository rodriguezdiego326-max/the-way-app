-- Staging V2, regular SOLAPATH test series. Read-only retrospective.
-- Use actual period boundaries. Never infer an absent receipt's dates.
-- Notification signature and nested transaction signature times differ.
begin read only;
with initial as (
  select r.* from billing_candidate.customer_sandbox_receipts r
  join billing_candidate.staging_sandbox_membership_fixture f on f.singleton and f.account_id=r.account_id
  where r.product_id='com.rfgforge.solapath.family.monthly'
    and r.purchased_at=timestamptz '2026-12-18 01:19:51+00'
    and r.transaction_id=r.original_id and not r.invalidated
), periods as (
  select r.* from billing_candidate.customer_sandbox_receipts r
  join initial a using(account_id,original_id,product_id)
), notices as (
  select i.transaction_id,min(i.received_at) delivered,min(i.signed_at) signed,count(*) as copies
  from billing_candidate.notification_inbox i join initial a on i.original_transaction_id=a.original_id
  where i.environment='Sandbox' and i.kind='reconcile' and i.notification_type='DID_RENEW'
    and i.received_at>=a.purchased_at
  group by i.transaction_id
), summary as (
  select n.*,p.purchased_at,p.recorded_at,p.invalidated,
    (select count(*) from periods r where r.expires_at=p.purchased_at and not r.invalidated
      and r.recorded_at<=n.delivered and r.transaction_id<>n.transaction_id) as anchors,
    exists(select from billing_candidate.notification_inbox b join initial a
      on b.original_transaction_id=a.original_id
      where b.environment='Sandbox' and b.received_at<=p.purchased_at
        and b.notification_type in ('EXPIRED','REFUND','REVOKE','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED')) blocked
  from notices n left join periods p using(transaction_id)
)
select delivered as notified_utc, purchased_at as start_utc,
  round(extract(epoch from purchased_at-delivered),3) as lead_seconds,
  round(extract(epoch from recorded_at-purchased_at),3) as device_receipt_delay_seconds,
  case when purchased_at is null then 'missing_receipt'
       when invalidated or blocked or copies<>1 then 'review'
       when anchors<>1 then 'missing_unique_predecessor'
       when delivered>=purchased_at then 'late_notice'
       when least(signed,delivered)<purchased_at-interval '60 seconds' then 'outside_timing_bound'
       else 'timing_aligned' end as retrospective_only
from summary order by delivered;
rollback;
