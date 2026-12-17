-- Read-only operator check for the dedicated SOLAPATH Staging subscription.
-- Run operations-health.sql separately for the production-candidate job queues.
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
    (select count(*) from signed_periods s where s.notification_type = 'SUBSCRIBED' and s.linked_to_prior_claim
      and not exists (select 1 from claims c where c.transaction_id = s.transaction_id)) as active_linked_purchases_awaiting_device_receipt
  from clock
)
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
  'active_linked_purchases_awaiting_device_receipt', active_linked_purchases_awaiting_device_receipt
) as staged_subscription_health
from assessment;

rollback;
