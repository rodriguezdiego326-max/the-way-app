-- Read only. The previous paid period is pinned to the first renewal after the 05:04 CT recovery.
-- Restrict to its first half-hour so subsequent cycles cannot be mistaken for the test.
begin read only;
with prev as (
 select r.* from billing_candidate.customer_sandbox_receipts r
 join billing_candidate.staging_sandbox_membership_fixture f using(account_id)
 where f.singleton and r.purchased_at='2026-12-18 11:04:48Z' and r.expires_at='2026-12-18 11:34:48Z'
 and not r.invalidated and r.product_id='com.rfgforge.solapath.family.monthly'
)
select i.notification_type,d.phase,i.signed_at,i.received_at,p.expires_at as prior_end,
 r.purchased_at,r.expires_at,r.recorded_at,r.invalidated,
 r.purchased_at<=statement_timestamp() and r.expires_at>statement_timestamp() and not r.invalidated as current,
 r.purchased_at=p.expires_at as continuous,r.recorded_at<r.expires_at as received_in_period
from prev p join billing_candidate.notification_inbox i
 on i.original_transaction_id=p.original_id and i.transaction_id<>p.transaction_id
left join billing_candidate.sandbox_retry_evidence d using(environment,notification_id)
left join billing_candidate.customer_sandbox_receipts r
 on r.account_id=p.account_id and r.product_id=p.product_id and r.original_id=p.original_id
 and r.transaction_id=i.transaction_id
where i.environment='Sandbox' and i.kind='reconcile'
 and i.received_at>='2026-12-18 11:32:00Z' and i.received_at<'2026-12-18 12:02:00Z'
order by i.received_at;
rollback;
