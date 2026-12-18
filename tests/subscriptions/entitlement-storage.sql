-- TEST CANDIDATE ONLY. Not a production migration.
-- This schema accepts normalized, independently verified server observations.
-- It does NOT authenticate Apple messages and is deliberately not exposed
-- through any application-facing API. Public checkout stays disabled.
create schema if not exists billing_candidate;
revoke all on schema billing_candidate from public, anon, authenticated;
grant usage on schema billing_candidate to service_role;

create table billing_candidate.lineages (
  original_transaction_id text primary key check (original_transaction_id ~ '^[0-9]{1,30}$'),
  account_id uuid not null,
  unique (original_transaction_id, account_id)
);
create table billing_candidate.observations (
  original_transaction_id text not null,
  account_id uuid not null,
  transaction_id text not null check (transaction_id ~ '^[0-9]{1,30}$'),
  observed_at timestamptz not null,
  signed_at timestamptz not null,
  product_id text not null check (product_id in (
    'com.rfgforge.solapath.plus.monthly', 'com.rfgforge.solapath.plus.annual',
    'com.rfgforge.solapath.family.monthly', 'com.rfgforge.solapath.family.annual'
  )),
  apple_status integer not null check (apple_status between 1 and 5),
  expires_at timestamptz not null,
  eligible boolean not null,
  environment text not null check (environment = 'Production'),
  primary key (original_transaction_id, observed_at),
  foreign key (original_transaction_id, account_id)
    references billing_candidate.lineages(original_transaction_id, account_id),
  check (isfinite(observed_at) and isfinite(signed_at) and isfinite(expires_at)),
  check (signed_at <= observed_at + interval '60 seconds'),
  check (not eligible or (apple_status = 1 and expires_at > observed_at))
);
create table billing_candidate.transaction_owners (
  transaction_id text primary key check (transaction_id ~ '^[0-9]{1,30}$'),
  original_transaction_id text not null references billing_candidate.lineages(original_transaction_id),
  unique(transaction_id, original_transaction_id)
);
alter table billing_candidate.observations add foreign key (transaction_id, original_transaction_id)
 references billing_candidate.transaction_owners(transaction_id, original_transaction_id);
alter table billing_candidate.lineages enable row level security;
alter table billing_candidate.observations enable row level security;
alter table billing_candidate.transaction_owners enable row level security;
revoke all on all tables in schema billing_candidate from public, anon, authenticated, service_role;

-- A later fetch may repeat the same signed transaction. Resolve ties in
-- favor of revocation until a strictly newer verified version is available.
-- Look across intervening denials, but never block a distinct renewal.
create index revoked_transaction_signatures on billing_candidate.observations
 (original_transaction_id,transaction_id,signed_at) where apple_status=5;
create function billing_candidate.is_newer_than_revocation(p_original text,p_transaction text,p_signed timestamptz)
returns boolean language sql stable security invoker set search_path='' as $$
 select p_signed is not null and not exists(
  select 1 from billing_candidate.observations o
  where o.original_transaction_id=p_original and o.transaction_id=p_transaction
   and o.apple_status=5 and o.signed_at>=p_signed
 )
$$;

-- One atomic write, serialized per subscription lineage. Only a trusted
-- server may call this after verifying the Apple response and the policy.
create function billing_candidate.record_observation(
  p_original text, p_account uuid, p_transaction text, p_observed timestamptz,
  p_signed timestamptz, p_product text, p_status integer, p_expires timestamptz,
  p_eligible boolean, p_environment text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid;
  v_transaction_lineage text;
  v_latest billing_candidate.observations%rowtype;
begin
  if p_original is null or p_original !~ '^[0-9]{1,30}$'
    or p_transaction is null or p_transaction !~ '^[0-9]{1,30}$'
    or p_account is null or p_observed is null or p_signed is null or p_expires is null
    or not pg_catalog.isfinite(p_observed) or not pg_catalog.isfinite(p_signed) or not pg_catalog.isfinite(p_expires)
    or p_observed > pg_catalog.clock_timestamp() + interval '60 seconds'
    or p_signed > p_observed + interval '60 seconds'
    or p_environment is distinct from 'Production'
    or p_product is null or p_product not in (
      'com.rfgforge.solapath.plus.monthly', 'com.rfgforge.solapath.plus.annual',
      'com.rfgforge.solapath.family.monthly', 'com.rfgforge.solapath.family.annual')
    or p_status is null or p_status not between 1 and 5 or p_eligible is null
    or (p_eligible and (p_status <> 1 or p_expires <= p_observed))
  then return 'rejected'; end if;
  insert into billing_candidate.lineages values (p_original,p_account) on conflict do nothing;
  select account_id into v_owner from billing_candidate.lineages where original_transaction_id=p_original for update;
  if v_owner is distinct from p_account then return 'ownership_conflict'; end if;
  select * into v_latest from billing_candidate.observations
    where original_transaction_id=p_original order by observed_at desc limit 1;
  if found then
    if p_observed < v_latest.observed_at or p_signed < v_latest.signed_at then return 'stale'; end if;
    if p_observed = v_latest.observed_at then
      if (p_transaction,p_signed,p_product,p_status,p_expires,p_eligible,p_environment)
         is not distinct from (v_latest.transaction_id,v_latest.signed_at,v_latest.product_id,
         v_latest.apple_status,v_latest.expires_at,v_latest.eligible,v_latest.environment)
      then return 'already_stored'; else return 'snapshot_conflict'; end if;
    end if;
  end if;
  if p_eligible and not billing_candidate.is_newer_than_revocation(p_original,p_transaction,p_signed)
  then return 'stale'; end if;
  insert into billing_candidate.transaction_owners values (p_transaction,p_original) on conflict do nothing;
  select original_transaction_id into v_transaction_lineage from billing_candidate.transaction_owners
    where transaction_id=p_transaction;
  if v_transaction_lineage is distinct from p_original then
    -- A collision must not leave a newly claimed empty lineage behind.
    raise exception 'transaction_lineage_conflict' using errcode='23505';
  end if;
  insert into billing_candidate.observations values
    (p_original,p_account,p_transaction,p_observed,p_signed,p_product,p_status,p_expires,p_eligible,p_environment);
  return 'stored';
end;
$$;

-- The optional grace ledger extends this private lookup. An elapsed
-- deadline still matters for scheduling, even when it no longer grants access.
create function billing_candidate.coverage_deadline(o billing_candidate.observations)
returns timestamptz language sql stable security invoker set search_path='' as $$
 select case when o.environment='Production' and o.apple_status=1 and o.eligible then o.expires_at end
$$;

-- A missing deadline (including unverified status 4) keeps the normal
-- cadence. PostgreSQL LEAST ignores nulls. Never schedule from a prior row.
create function billing_candidate.refresh_due_at(o billing_candidate.observations)
returns timestamptz language sql stable security invoker set search_path='' as $$
 select case
  when (o.eligible and o.apple_status=1) or o.apple_status=4 then
   least(o.observed_at+interval '5 minutes',billing_candidate.coverage_deadline(o))
  when o.apple_status=3 then o.observed_at+interval '15 minutes'
  else o.observed_at+interval '24 hours'
 end
$$;

-- Server-only candidate resolver. No family seat inheritance, no grants, no
-- app-owner override, no caller-supplied clock. The newest denied observation
-- supersedes an older eligible one; expired/stale observations never grant.
create function billing_candidate.resolve_purchaser(p_account uuid)
returns text language sql stable security definer set search_path = '' as $$
  with newest as (
    select distinct on (o.original_transaction_id) o.*
    from billing_candidate.observations o where o.account_id=p_account
    order by o.original_transaction_id, o.observed_at desc
  ), valid as (
    select product_id from newest
    where eligible and apple_status=1 and expires_at>statement_timestamp()
      and observed_at<=statement_timestamp()
      and observed_at>statement_timestamp()-interval '15 minutes'
  )
  select case when exists(select 1 from valid where product_id like 'com.rfgforge.solapath.family.%') then 'family'
    when exists(select 1 from valid where product_id like 'com.rfgforge.solapath.plus.%') then 'personal_plus'
    else 'free' end;
$$;
revoke all on all functions in schema billing_candidate from public,anon,authenticated,service_role;
grant execute on function billing_candidate.record_observation(text,uuid,text,timestamptz,timestamptz,text,integer,timestamptz,boolean,text) to service_role;
grant execute on function billing_candidate.resolve_purchaser(uuid) to service_role;
