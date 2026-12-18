-- Regular SOLAPATH in Staging V2. No account, receipt or notification IDs leave the database.
-- Use the matching event and receipt, never a guessed renewal interval.
begin read only;
with initial as (
  select r.* from billing_candidate.customer_sandbox_receipts r
  join billing_candidate.staging_sandbox_membership_fixture f on f.singleton and f.account_id=r.account_id
  where r.product_id='com.rfgforge.solapath.family.monthly'
    and r.purchased_at=timestamptz '2026-12-18 01:19:51+00'
    and r.recorded_at between '2026-12-18 01:18:17.625283+00' and '2026-12-18 01:20:43.099585+00'
), renewals as (
  select i.transaction_id, min(i.received_at) as notified, count(*) as notifications,
    p.account_id,p.product_id,p.original_id
  from initial p join billing_candidate.notification_inbox i
    on i.original_transaction_id=p.original_id and i.environment='Sandbox'
   and i.notification_type='DID_RENEW' and i.transaction_id<>p.transaction_id
   and i.received_at>=p.purchased_at
  group by i.transaction_id,p.account_id,p.product_id,p.original_id
)
select n.notified as notified_utc,n.notifications,
  r.purchased_at as starts_utc,r.expires_at as ends_utc,r.recorded_at as recorded_utc,
  round(extract(epoch from r.purchased_at-n.notified),3) as notification_lead_seconds,
  round(extract(epoch from r.recorded_at-r.purchased_at),3) as receipt_delay_seconds,
  case when r.transaction_id is null then 'unmatched'
       when r.invalidated then 'invalidated'
       when r.expires_at<=statement_timestamp() then 'matched_expired'
       when r.purchased_at<=statement_timestamp() then 'matched_current'
       else 'matched_future' end as period_match
from renewals n left join billing_candidate.customer_sandbox_receipts r
  on r.original_id=n.original_id and r.transaction_id=n.transaction_id
 and r.account_id=n.account_id and r.product_id=n.product_id
order by n.notified desc limit 16;
rollback;
