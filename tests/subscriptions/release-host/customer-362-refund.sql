-- Build 362. Staging V2 only, after the 361 natural expiration.
-- Limit to the first new Family Monthly purchase for the fixture and
-- match every notification on BOTH original and current transaction.
-- Keep IDs, proof material and sessions inside the database.
begin read only;
with fixture as (
  select f.account_id from billing_candidate.staging_sandbox_membership_fixture f where singleton
), receipts as (
  select r.* from billing_candidate.customer_sandbox_receipts r join fixture f using(account_id)
), candidate as (
  select * from receipts where product_id='com.rfgforge.solapath.family.monthly'
    and purchased_at >= '2026-12-18 07:24:28+00' and recorded_at >= '2026-12-18 07:24:28+00'
  order by purchased_at,recorded_at limit 1
), events as (
  select i.notification_type, i.received_at from billing_candidate.notification_inbox i
  join candidate c on c.original_id=i.original_transaction_id and c.transaction_id=i.transaction_id
  where i.environment='Sandbox' and i.received_at>=c.purchased_at-interval '60 seconds'
), state as (
  select statement_timestamp() as checked_utc,
    (select public.billing_customer_sandbox(f.account_id,s.id,null) - 'transactionId'
       from fixture f join auth.sessions s on s.user_id=f.account_id
       where billing_candidate.check_active_session(f.account_id,s.id) is true
       order by s.created_at desc limit 1) as membership,
    not exists(select from billing_candidate.customer_sandbox_window) as checkout_removed,
    billing_candidate.release_enabled() is false
      and (select enabled from billing_candidate.purchase_binding_config where singleton) is false
      and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
      and (select enabled from billing_candidate.grace_config where singleton) is false as release_controls_off
)
select s.*, c.purchased_at,c.recorded_at,c.expires_at,c.invalidated,
  c.expires_at>s.checked_utc as inside_original_period,
  (select count(*) from receipts) as total_receipts,
  (select count(*) from receipts r where r.purchased_at>=c.purchased_at) as periods_since_purchase,
  (select bool_or(received_at>=c.recorded_at and received_at<c.expires_at) from events
    where notification_type='REFUND') as refund_during_recorded_period,
  (select bool_or(received_at>=c.recorded_at and received_at<c.expires_at) from events
    where notification_type='REVOKE') as revoke_during_recorded_period,
  (select min(received_at) from events where notification_type='SUBSCRIBED') as subscribed_at,
  (select min(received_at) from events where notification_type='REFUND') as refund_at,
  (select min(received_at) from events where notification_type='REVOKE') as revoke_at,
  (select min(received_at) from events where notification_type='EXPIRED') as expired_at,
  (select count(*) from events where notification_type in ('REFUND_DECLINED','REFUND_REVERSED')) as contrary_events
from state s left join candidate c on true;
rollback;
