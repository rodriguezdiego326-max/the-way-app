begin read only;
-- Staging V2 only. No identifiers leave the database.
-- Separate a lapse in proof from an actual Apple terminal event.
with initial as (
  select r.* from billing_candidate.customer_sandbox_receipts r
  join billing_candidate.staging_sandbox_membership_fixture f on f.singleton and f.account_id=r.account_id
  where r.product_id='com.rfgforge.solapath.family.monthly'
    and r.purchased_at='2026-12-18 01:19:51+00'
    and r.recorded_at between '2026-12-18 01:18:17.625283+00' and '2026-12-18 01:20:43.099585+00'
), period_receipts as (
  select r.* from billing_candidate.customer_sandbox_receipts r
  where exists(select from initial a where a.original_id=r.original_id and a.account_id=r.account_id)
), events as (
  select i.transaction_id, i.notification_type, i.state, i.received_at,
    exists(select from initial a where a.transaction_id=i.transaction_id) as first_period,
    exists(select from period_receipts r where r.transaction_id=i.transaction_id) as recorded
  from billing_candidate.notification_inbox i
  where i.environment='Sandbox' and i.received_at>='2026-12-18 01:18:17.625283+00'
    and exists(select from initial a where a.original_id=i.original_transaction_id)
), last_receipt as (
   select * from period_receipts where product_id='com.rfgforge.solapath.family.monthly'
   order by purchased_at desc, recorded_at desc limit 1
), recent as (
   select e.* from events e cross join last_receipt l
   where e.transaction_id=l.transaction_id or e.received_at>=l.recorded_at
), actual as (
   select statement_timestamp()  as checked_utc,
   (select public.billing_customer_sandbox(f.account_id,s.id,null) - 'transactionId' from billing_candidate.staging_sandbox_membership_fixture f join auth.sessions s on s.user_id=f.account_id where f.singleton and billing_candidate.check_active_session(f.account_id,s.id) is true order by s.created_at desc limit 1) as membership
)
select a.checked_utc,a.membership,l.purchased_at as period_start,l.expires_at as period_end,l.invalidated,
 (select count(*) from period_receipts) as receipts,
 (select count(*) from period_receipts where not invalidated and purchased_at<=a.checked_utc and expires_at>a.checked_utc) as current_periods,
 (select count(*) from billing_candidate.customer_sandbox_window) as windows,
 (select count(*) from events where notification_type='DID_RENEW') as renewal_notices,
 (select max(received_at) from events where notification_type='DID_RENEW') as latest_renewal,
 (select max(received_at) from recent where notification_type='DID_RENEW' and not recorded and transaction_id<>l.transaction_id) as additional_renewal,
 (select max(received_at) from recent where transaction_id=l.transaction_id and notification_type='EXPIRED') as exact_expiry,
 (select max(received_at) from recent where notification_type in ('REFUND','REVOKE','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED')) as other_adverse,
 (select max(received_at) from recent where notification_type='EXPIRED' and transaction_id<>l.transaction_id) as other_expiry
from actual a cross join last_receipt l;
rollback;
