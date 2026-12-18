-- Staging V2. Read-only comparison with the last confirmed Build 362 period.
-- Verify the device's reported version separately. This query does not imply which app made a request.
begin read only;
with prior as (
  select r.* from billing_candidate.customer_sandbox_receipts r
  join billing_candidate.staging_sandbox_membership_fixture f using(account_id)
  where f.singleton and r.product_id='com.rfgforge.solapath.family.monthly'
  and r.purchased_at='2026-12-18T11:34:48Z' and r.expires_at='2026-12-18T12:04:48Z'
)
select statement_timestamp() as checked_at,p.expires_at as prior_paid_end,
 i.notification_type,d.phase,i.received_at,
 i.transaction_id=p.transaction_id as prior_transaction,
 r.purchased_at,r.expires_at,r.recorded_at,r.invalidated,
 r.purchased_at=p.expires_at as consecutive,
 r.purchased_at<=statement_timestamp() and r.expires_at>statement_timestamp() and not r.invalidated as current_receipt
from prior p left join billing_candidate.notification_inbox i
 on i.environment='Sandbox' and i.kind='reconcile' and i.original_transaction_id=p.original_id
 and i.received_at>='2026-12-18T11:55:00Z'
left join billing_candidate.sandbox_retry_evidence d using(environment,notification_id)
left join billing_candidate.customer_sandbox_receipts r
 on r.original_id=p.original_id and r.account_id=p.account_id and r.product_id=p.product_id
 and r.transaction_id=i.transaction_id
order by i.received_at;
rollback;
