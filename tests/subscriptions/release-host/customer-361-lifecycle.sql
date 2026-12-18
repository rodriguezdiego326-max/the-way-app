-- Staging V2 only. Read after the 360 to 361 update and again across a new period.
-- Keep Apple and account identifiers inside the database.
begin read only;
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
)
select statement_timestamp() as checked_utc,
  (select count(*) from period_receipts where not invalidated and purchased_at <= statement_timestamp()
    and expires_at > statement_timestamp() and product_id='com.rfgforge.solapath.family.monthly') as current_family_periods,
  (select count(distinct transaction_id) from period_receipts) as transaction_count,
  (select max(recorded_at) from period_receipts) as latest_recorded_utc,
  (select max(received_at) from events where notification_type='DID_RENEW') as latest_renewal_utc,
  (select count(*) from initial) as first_receipts,
  (select count(*) from events where first_period and notification_type='SUBSCRIBED') as matching_subscribed,
  (select count(*) from period_receipts) as series_receipts,
  (select max(expires_at) from period_receipts where not invalidated) as latest_receipt_expiry,
  (select count(*) from events where notification_type='DID_RENEW') as renewal_events,
  (select count(distinct transaction_id) from events where notification_type='DID_RENEW' and recorded and not first_period) as distinct_renewals_matched,
  (select count(*) from events where notification_type='DID_RENEW' and not recorded) as renewals_without_receipt,
  (select count(*) from events where notification_type in ('EXPIRED','REFUND','REVOKE')) as terminal_events,
  (select count(*) from events where state='queued') as queued_events,
  not exists(select from billing_candidate.customer_sandbox_window) as window_removed,
  billing_candidate.release_enabled() is false
    and (select enabled from billing_candidate.purchase_binding_config where singleton) is false
    and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
    and (select enabled from billing_candidate.grace_config where singleton) is false as release_controls_off;
rollback;
