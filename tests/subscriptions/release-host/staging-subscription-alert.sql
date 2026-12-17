-- Scheduled operator alert for the dedicated SOLAPATH Staging subscription.
-- Output contains only state, counts and timestamps.
begin read only;

with clock as (
  select statement_timestamp() as checked_at
), fixture as (
  select f.account_id, c.checked_at
  from billing_candidate.staging_sandbox_membership_fixture f cross join clock c
  where f.singleton
), claims as (
  select c.transaction_id, c.original_transaction_id, c.recorded_at, c.expires_at
  from billing_candidate.staging_family_sandbox_claims c join fixture f using (account_id)
  where c.recorded_at <= f.checked_at
), events as (
  select e.transaction_id, e.original_transaction_id, e.notification_type,
    e.received_at, e.expires_at, e.revoked_at
  from billing_candidate.staging_family_apple_sandbox_events e join fixture f using (account_id)
  where e.received_at <= f.checked_at
), revocations as (
  select distinct transaction_id
  from events
  where revoked_at is not null or notification_type in ('REFUND', 'REVOKE')
), signed_periods as (
  select e.transaction_id, e.notification_type, e.expires_at, e.received_at,
    exists (
      select 1 from claims c
      where c.original_transaction_id = e.original_transaction_id
        and (e.notification_type = 'DID_RENEW'
          or (c.transaction_id <> e.transaction_id and c.recorded_at <= e.received_at))
    ) as linked_to_prior_claim
  from events e cross join clock
  where e.notification_type in ('SUBSCRIBED', 'DID_RENEW')
    and e.expires_at > clock.checked_at
    and not exists (select 1 from revocations r where r.transaction_id = e.transaction_id)
), potential_periods as (
  select c.expires_at
  from claims c
  where not exists (select 1 from revocations r where r.transaction_id = c.transaction_id)
  union all
  select expires_at from signed_periods where linked_to_prior_claim
), assessment as (
  select clock.checked_at,
    billing_candidate.release_enabled() is false
      and (select enabled from billing_candidate.purchase_binding_config where singleton) is false
      and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
      and (select enabled from billing_candidate.grace_config where singleton) is false as sandbox_controls_verified,
    (select count(*) from fixture) as fixture_count,
    exists (select 1 from claims) as device_claim_history,
    (select billing_candidate.staging_sandbox_membership_at(f.account_id, f.checked_at) from fixture f) as projected,
    (select max(expires_at) from potential_periods where expires_at > clock.checked_at) as expected_active_until,
    (select max(received_at) from events) as latest_notification_at,
    (select max(recorded_at) from claims) as latest_device_claim_at,
    (select count(*) from signed_periods s where not s.linked_to_prior_claim
      and not exists (select 1 from claims c where c.transaction_id = s.transaction_id)) as active_periods_without_binding,
    (select count(*) from signed_periods s where not s.linked_to_prior_claim
      and s.received_at <= clock.checked_at - interval '15 minutes'
      and not exists (select 1 from claims c where c.transaction_id = s.transaction_id)) as overdue_unbound_periods,
    (select count(*) from signed_periods s where s.notification_type = 'SUBSCRIBED' and s.linked_to_prior_claim
      and not exists (select 1 from claims c where c.transaction_id = s.transaction_id)) as active_linked_purchases_awaiting_device_receipt
  from clock
), staging_check as (
select jsonb_build_object(
  'checked_at', checked_at,
  'status', case
    when not sandbox_controls_verified or fixture_count <> 1 then 'STAGING_SCOPE_MISMATCH'
    when not device_claim_history then 'SIGNED_PURCHASE_FIXTURE_REQUIRED'
    when projected is null
      or (projected->>'familyAccess')::boolean is distinct from (expected_active_until is not null)
      or projected->>'plan' is distinct from (case when expected_active_until is not null then 'family' else 'free' end)
      or (expected_active_until is not null and (projected->>'expiresAt')::timestamptz is distinct from expected_active_until)
      then 'ENTITLEMENT_MISMATCH'
    when active_periods_without_binding > 0 then 'ACTIVE_PURCHASE_AWAITING_BINDING'
    else 'MATCHED'
  end,
  'sandbox_controls_verified', sandbox_controls_verified,
  'current_plan', projected->>'plan',
  'expected_active_until', expected_active_until,
  'latest_notification_at', latest_notification_at,
  'latest_device_claim_at', latest_device_claim_at,
  'active_periods_without_binding', active_periods_without_binding,
  'overdue_unbound_periods', overdue_unbound_periods,
  'active_linked_purchases_awaiting_device_receipt', active_linked_purchases_awaiting_device_receipt
) as health
from assessment
), queue_check as (
select jsonb_build_object(
 'billing_enabled',billing_candidate.release_enabled(),
 'notification_ready',(select count(*) from billing_candidate.notification_inbox i where i.environment='Production' and i.kind='reconcile' and i.state='queued' and i.available_at<=statement_timestamp() and not exists(select 1 from billing_candidate.notification_review r where r.notification_id=i.notification_id)),
 'notification_expired_leases',(select count(*) from billing_candidate.notification_inbox i where i.environment='Production' and i.state='leased' and i.lease_until<=statement_timestamp() and not exists(select 1 from billing_candidate.notification_review r where r.notification_id=i.notification_id)),
 'notification_quarantine',(select count(*) from billing_candidate.notification_review),
 'refresh_ready',(select count(*) from billing_candidate.refresh_jobs where state='queued' and available_at<=statement_timestamp()),
 'refresh_expired_leases',(select count(*) from billing_candidate.refresh_jobs where state='leased' and lease_until<=statement_timestamp()),
 'refresh_review',(select count(*) from billing_candidate.refresh_jobs where state='review'),
 'stale_active_lineages',(select count(*) from (select distinct on(original_transaction_id) eligible,apple_status,expires_at,observed_at from billing_candidate.observations order by original_transaction_id,observed_at desc) o where o.eligible and o.apple_status=1 and o.expires_at>statement_timestamp() and o.observed_at<=statement_timestamp()-interval '15 minutes')
) as health
), review_check as (
  -- Recognize the historical synthetic rows from the Dec 15 recovery inventory.
  select
    (select count(*) from billing_candidate.notification_review
      where recorded_at <> '2026-01-01T00:00:00Z'::timestamptz
        or reason not in ('review', 'unbound')) as new_notification_reviews,
    (select count(*) from billing_candidate.refresh_jobs
      where state = 'review' and (available_at <> '2026-01-01T00:00:00Z'::timestamptz or attempts <> 0))
      as new_refresh_reviews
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
)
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
from alerts;

rollback;
