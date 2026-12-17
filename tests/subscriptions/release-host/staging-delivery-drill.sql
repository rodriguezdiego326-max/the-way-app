-- SOLAPATH one-time delivery drill. No customer data or database tables.
-- Alert decision copied verbatim from staging-subscription-alert.sql
-- Git blob 7a6c62ce25bcf845c09903ef3942b1e21d180382.
begin read only;

with staging_check as (
  select jsonb_build_object(
    'checked_at',statement_timestamp(), 'status','MATCHED',
    'current_plan','synthetic', 'overdue_unbound_periods',0
  ) as health
), queue_check as (
  select jsonb_build_object(
    'billing_enabled',false, 'notification_ready',0, 'notification_expired_leases',0,
    'refresh_ready',ready, 'refresh_expired_leases',0, 'stale_active_lineages',0,
    'notification_quarantine',6, 'refresh_review',3
  ) as health
  from (values (0),(1)) as cases(ready)
), review_check as (
  select 0 as new_notification_reviews, 0 as new_refresh_reviews
), alerts as (
  select s.health as staging, q.health as queues, r.*,
    array_remove(array[
      case when s.health->>'status' in ('STAGING_SCOPE_MISMATCH','SIGNED_PURCHASE_FIXTURE_REQUIRED','ENTITLEMENT_MISMATCH')
        then s.health->>'status' end,
      case when (s.health->>'overdue_unbound_periods')::bigint > 0 then 'PURCHASE_BINDING_OVERDUE' end,
      case when (q.health->>'notification_ready')::bigint > 0 then 'NOTIFICATION_JOBS_READY' end,
      case when (q.health->>'notification_expired_leases')::bigint > 0 then 'NOTIFICATION_LEASE_EXPIRED' end,
      case when (q.health->>'refresh_ready')::bigint > 0 then 'REFRESH_JOBS_READY' end,
      case when (q.health->>'refresh_expired_leases')::bigint > 0 then 'REFRESH_LEASE_EXPIRED' end,
      case when (q.health->>'stale_active_lineages')::bigint > 0 then 'STALE_ACTIVE_LINEAGE' end,
      case when r.new_notification_reviews > 0 or (q.health->>'notification_quarantine')::bigint > 6
        then 'NOTIFICATION_REVIEW_ADDED' end,
      case when r.new_refresh_reviews > 0 or (q.health->>'refresh_review')::bigint > 3 then 'REFRESH_REVIEW_ADDED' end
    ], null) as issue_codes
  from staging_check s cross join queue_check q cross join review_check r
), decisions as (
select jsonb_build_object(
  'checked_at', staging->'checked_at',
  'state', case when cardinality(issue_codes) = 0 then 'QUIET' else 'ALERT' end,
  'issue_codes', issue_codes,
  'staging_plan', staging->'current_plan',
  'staging_status', staging->'status',
  'queue_counts', queues,
  'new_notification_reviews', new_notification_reviews,
  'new_refresh_reviews', new_refresh_reviews,
  'overdue_unbound_periods', staging->'overdue_unbound_periods'
) as staging_subscription_alert
from alerts
)
select jsonb_build_object(
  'test_only',true,
  'reference', 'SP-' || to_char(statement_timestamp() at time zone 'UTC','MMDD-HH24MISS'),
  'checked_at',statement_timestamp(),
  'control', (select staging_subscription_alert from decisions
    where staging_subscription_alert #>> '{queue_counts,refresh_ready}'='0'),
  'simulation', (select staging_subscription_alert from decisions
    where staging_subscription_alert #>> '{queue_counts,refresh_ready}'='1')
) as staging_delivery_drill;

rollback;
