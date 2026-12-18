-- Build 363, Staging V2. Inspect the individual gap and both adjacent receipts.
-- This supplies no proof, calls no recovery routine and returns no identifiers.
begin read only;
with receipts as (
 select r.* from billing_candidate.customer_sandbox_receipts r
 join billing_candidate.staging_sandbox_membership_fixture f using(account_id)
 where f.singleton and r.product_id='com.rfgforge.solapath.family.monthly'
), series as (
 select original_id from receipts where purchased_at=timestamptz '2026-12-18 12:34:48Z'
  and expires_at=timestamptz '2026-12-18 13:04:48Z'
), periods as (
 select i.received_at,r.purchased_at,r.expires_at,r.recorded_at,
   r.purchased_at=lag(r.expires_at) over(order by i.received_at) as adjacent,
   r.recorded_at>=r.expires_at as received_late,r.invalidated,
   r.purchased_at<=statement_timestamp() and r.expires_at>statement_timestamp() and not r.invalidated as active,
   i.notification_type='DID_RENEW' and d.phase is null as ordinary
 from series s join billing_candidate.notification_inbox i on i.original_transaction_id=s.original_id
 left join billing_candidate.sandbox_retry_evidence d using(environment,notification_id)
 left join receipts r on r.original_id=s.original_id and r.transaction_id=i.transaction_id
 where i.environment='Sandbox' and i.kind='reconcile'
  and i.received_at>=timestamptz '2026-12-18 11:32:00Z' and i.received_at<timestamptz '2026-12-18 13:02:00Z'
)
select * from periods order by received_at;
rollback;
