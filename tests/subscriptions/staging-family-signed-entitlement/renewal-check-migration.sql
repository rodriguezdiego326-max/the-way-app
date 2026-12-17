create function billing_candidate.staging_sandbox_membership_at(
  p_account uuid, p_at timestamptz
)
returns jsonb
language sql stable security invoker set search_path to ''
as $function$
  with fixture as (
    select f.*
    from billing_candidate.staging_sandbox_membership_fixture f
    where f.singleton and f.account_id=p_account and f.expires_at is not null
      and billing_candidate.release_enabled() is false
      and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
      and (select enabled from billing_candidate.purchase_binding_config where singleton) is false
  ), claims as (
    select c.transaction_id, c.original_transaction_id, c.expires_at
    from billing_candidate.staging_family_sandbox_claims c
    join fixture f on f.account_id = c.account_id
    where c.recorded_at <= p_at
  ), events as (
    select e.original_transaction_id, e.transaction_id, e.notification_type, e.expires_at, e.revoked_at
    from billing_candidate.staging_family_apple_sandbox_events e
    join fixture f on f.account_id = e.account_id
    where e.received_at <= p_at
  ), grants as (
    select transaction_id, original_transaction_id, expires_at from claims
    union
    select e.transaction_id, e.original_transaction_id, e.expires_at
    from events e
    where e.notification_type = 'DID_RENEW' and e.revoked_at is null
      and exists (select 1 from claims c where c.original_transaction_id = e.original_transaction_id)
  ), signed_plan as (
    select max(g.expires_at) as usable_until
    from grants g where not exists (
      select 1 from events e where e.transaction_id = g.transaction_id
        and (e.revoked_at is not null or e.notification_type in ('REFUND','REVOKE'))
    )
  ), decision as (
    select fixture.*,
      case when exists (select 1 from claims)
        then coalesce(signed_plan.usable_until, p_at)
        else fixture.expires_at end as effective_expiry,
      exists (select 1 from claims) as verified_apple
    from fixture cross join signed_plan
  ), latest_period as (
    select transaction_id, original_transaction_id, expires_at
    from grants order by expires_at desc nulls last, transaction_id desc limit 1
  ), renewal_check as (
    select latest.expires_at + interval '30 seconds' as check_until
    from latest_period latest cross join decision d
    where latest.expires_at = d.effective_expiry
      and p_at >= latest.expires_at and p_at < latest.expires_at + interval '30 seconds'
      and not exists (
        select 1 from events e
        where e.original_transaction_id = latest.original_transaction_id
          and (e.transaction_id = latest.transaction_id or e.expires_at >= latest.expires_at)
          and (e.revoked_at is not null or e.notification_type in
            ('EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED','REFUND','REVOKE'))
      )
  )
  select pg_catalog.jsonb_build_object(
    'plan', case when effective_expiry > p_at then 'family' else 'free' end,
    'familyAccess', effective_expiry > p_at,
    'expiresAt', effective_expiry, 'evaluatedAt', p_at,
    'verifiedApplePurchase', verified_apple,
    'renewalCheckUntil', (select check_until from renewal_check),
    'deviceTestAvailable', coalesce(not verified_apple and device_test_until > p_at
      and device_started_at is null and device_credentials_at is not null,false)
  )
  from decision
$function$;

revoke all on function billing_candidate.staging_sandbox_membership_at(uuid, timestamptz)
from public, anon, authenticated;

create or replace function public.get_my_staging_sandbox_membership()
returns jsonb
language sql stable security definer set search_path to ''
as $function$
  select billing_candidate.staging_sandbox_membership_at(auth.uid(), statement_timestamp())
$function$;
