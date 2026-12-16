create table billing_candidate.staging_family_sandbox_claims (
  transaction_id text primary key check (transaction_id ~ '^[0-9]{1,30}$'),
  original_transaction_id text not null check (original_transaction_id ~ '^[0-9]{1,30}$'),
  account_id uuid not null check (account_id = '38bd8279-0a13-462b-9563-45d5c830ea5d'::uuid),
  purchased_at timestamptz not null,
  expires_at timestamptz not null,
  signed_at timestamptz not null,
  recorded_at timestamptz not null default statement_timestamp(),
  check (purchased_at < expires_at and purchased_at <= signed_at)
);
alter table billing_candidate.staging_family_sandbox_claims enable row level security;
revoke all on table billing_candidate.staging_family_sandbox_claims from public, anon, authenticated;
create index staging_family_sandbox_claims_account_lineage
  on billing_candidate.staging_family_sandbox_claims (account_id, original_transaction_id);

create function public.billing_record_staging_family_sandbox_claim(
  p_account uuid, p_original text, p_transaction text, p_purchased timestamptz,
  p_expires timestamptz, p_signed timestamptz
) returns text
language plpgsql security definer set search_path to ''
as $function$
declare
  prior billing_candidate.staging_family_sandbox_claims;
  moment timestamptz := statement_timestamp();
begin
  if p_account is distinct from '38bd8279-0a13-462b-9563-45d5c830ea5d'::uuid
      or p_original is null or p_original !~ '^[0-9]{1,30}$'
      or p_transaction is null or p_transaction !~ '^[0-9]{1,30}$'
      or p_purchased is null or p_purchased > moment or p_expires is null or p_expires <= p_purchased
      or p_signed is null or p_signed < p_purchased or p_signed > moment + interval '1 minute'
      or billing_candidate.release_enabled() is distinct from false
      or (select enabled from billing_candidate.feature_enforcement_config where singleton) is distinct from false
      or (select enabled from billing_candidate.purchase_binding_config where singleton) is distinct from false then
    return 'rejected';
  end if;

  if p_expires > moment and p_purchased >= moment - interval '15 minutes' then
    insert into billing_candidate.staging_family_sandbox_claims
      (transaction_id, original_transaction_id, account_id, purchased_at, expires_at, signed_at)
    values (p_transaction, p_original, p_account, p_purchased, p_expires, p_signed)
    on conflict (transaction_id) do nothing;
    if found then return 'recorded'; end if;
  end if;

  select c.* into prior from billing_candidate.staging_family_sandbox_claims c
  where c.transaction_id = p_transaction;
  if not found then return 'not_current'; end if;
  if prior.account_id = p_account and prior.original_transaction_id = p_original
    and prior.purchased_at = p_purchased and prior.expires_at = p_expires then
    return 'already_recorded';
  end if;
  return 'conflict';
end;
$function$;

revoke all on function public.billing_record_staging_family_sandbox_claim(
  uuid, text, text, timestamptz, timestamptz, timestamptz
) from public, anon, authenticated;
grant execute on function public.billing_record_staging_family_sandbox_claim(
  uuid, text, text, timestamptz, timestamptz, timestamptz
) to service_role;

create or replace function public.get_my_staging_sandbox_membership()
returns jsonb
language sql stable security definer set search_path to ''
as $function$
  with fixture as (
    select f.*
    from billing_candidate.staging_sandbox_membership_fixture f
    where f.singleton and f.account_id=auth.uid() and f.expires_at is not null
      and billing_candidate.release_enabled() is false
      and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
      and (select enabled from billing_candidate.purchase_binding_config where singleton) is false
  ), claims as (
    select c.transaction_id, c.original_transaction_id, c.expires_at, c.account_id
    from billing_candidate.staging_family_sandbox_claims c
    join fixture f on f.account_id = c.account_id
  ), grants as (
    select transaction_id, expires_at from claims
    union
    select e.transaction_id, e.expires_at
    from billing_candidate.staging_family_apple_sandbox_events e
    where e.notification_type = 'DID_RENEW' and e.revoked_at is null
      and exists (select 1 from claims c where c.account_id = e.account_id
        and c.original_transaction_id = e.original_transaction_id)
  ), signed_plan as (
    select max(g.expires_at) as usable_until
    from grants g where not exists (
      select 1 from billing_candidate.staging_family_apple_sandbox_events e
      where e.account_id = auth.uid() and e.transaction_id = g.transaction_id
        and (e.revoked_at is not null or e.notification_type in ('REFUND','REVOKE'))
    )
  ), decision as (
    select fixture.*,
      case when exists (select 1 from claims)
        then coalesce(signed_plan.usable_until, statement_timestamp())
        else fixture.expires_at end as effective_expiry,
      exists (select 1 from claims) as verified_apple
    from fixture cross join signed_plan
  )
  select pg_catalog.jsonb_build_object(
    'plan', case when effective_expiry > statement_timestamp() then 'family' else 'free' end,
    'familyAccess', effective_expiry > statement_timestamp(),
    'expiresAt', effective_expiry, 'evaluatedAt', statement_timestamp(),
    'verifiedApplePurchase', verified_apple,
    'deviceTestAvailable', coalesce(not verified_apple and device_test_until > statement_timestamp()
      and device_started_at is null and device_credentials_at is not null,false)
  )
  from decision
$function$;
