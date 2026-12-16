-- Staging Sandbox diagnostics only. Paid entitlement tables are not referenced.
create table billing_candidate.sandbox_reconciliation_batches (
  expiry_payload_hash text primary key check (expiry_payload_hash ~ '^[a-f0-9]{64}$'),
  expiry_notification_id uuid not null unique,
  original_transaction_id text not null check (original_transaction_id ~ '^[0-9]{1,30}$'),
  product_id text not null check (product_id in (
    'com.rfgforge.solapath.plus.monthly', 'com.rfgforge.solapath.plus.annual',
    'com.rfgforge.solapath.family.monthly', 'com.rfgforge.solapath.family.annual'
  )),
  notification_ids uuid[] not null,
  authorized_until timestamptz not null check (isfinite(authorized_until)),
  check (cardinality(notification_ids) between 1 and 20
    and array_position(notification_ids, null) is null
    and expiry_notification_id = any(notification_ids))
);

create table billing_candidate.sandbox_reconciliation_observations (
  expiry_payload_hash text primary key
    references billing_candidate.sandbox_reconciliation_batches(expiry_payload_hash),
  environment text not null default 'Sandbox' check (environment = 'Sandbox'),
  original_transaction_id text not null,
  transaction_id text not null check (transaction_id ~ '^[0-9]{1,30}$'),
  product_id text not null,
  apple_status integer not null default 2 check (apple_status = 2),
  entitlement_status text not null default 'expired' check (entitlement_status = 'expired'),
  eligible boolean not null default false check (not eligible),
  expires_at timestamptz not null check (isfinite(expires_at)),
  apple_signed_at timestamptz not null check (isfinite(apple_signed_at)),
  observed_at timestamptz not null default clock_timestamp(),
  completed_events integer not null check (completed_events between 1 and 20),
  check (expires_at <= observed_at)
);

alter table billing_candidate.sandbox_reconciliation_batches enable row level security;
alter table billing_candidate.sandbox_reconciliation_observations enable row level security;
revoke all on billing_candidate.sandbox_reconciliation_batches,
  billing_candidate.sandbox_reconciliation_observations from public, anon, authenticated, service_role;

-- The approved, already-verified EXPIRED JWS is the invocation capability.
-- Its hash is checked before the worker performs certificate/OCSP validation.
create function public.billing_sandbox_reconciliation_authorized(p_hash text)
returns boolean language sql stable security definer set search_path = '' as $$
  select billing_candidate.release_enabled() is false and exists (
    select 1 from billing_candidate.sandbox_reconciliation_batches b
    where b.expiry_payload_hash = p_hash and b.authorized_until > statement_timestamp()
  );
$$;

create function public.billing_commit_sandbox_expiry(
  p_hash text, p_expiry_id uuid, p_original text, p_transaction text,
  p_product text, p_expires timestamptz, p_signed timestamptz
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  batch billing_candidate.sandbox_reconciliation_batches%rowtype;
  prior billing_candidate.sandbox_reconciliation_observations%rowtype;
  terminal billing_candidate.notification_inbox%rowtype;
  observed timestamptz;
  processed integer;
begin
  if billing_candidate.release_enabled() is distinct from false then
    raise exception 'sandbox_reconciliation_disabled';
  end if;

  select * into batch from billing_candidate.sandbox_reconciliation_batches
    where expiry_payload_hash = p_hash for update;
  observed := pg_catalog.clock_timestamp();
  if not found or batch.authorized_until <= observed
    or batch.expiry_notification_id is distinct from p_expiry_id
    or batch.original_transaction_id is distinct from p_original
    or batch.product_id is distinct from p_product
    or p_transaction is null or p_transaction !~ '^[0-9]{1,30}$'
    or p_expires is null or not pg_catalog.isfinite(p_expires) or p_expires > observed
    or p_signed is null or not pg_catalog.isfinite(p_signed) or p_signed > observed + interval '60 seconds'
  then raise exception 'sandbox_proof_outside_batch'; end if;

  select * into terminal from billing_candidate.notification_inbox
    where environment = 'Sandbox' and notification_id = p_expiry_id
      and notification_type = 'EXPIRED' and payload_hash = p_hash
      and original_transaction_id = p_original and transaction_id = p_transaction
      and signed_at >= p_expires;
  if not found then raise exception 'sandbox_expiry_receipt_missing'; end if;

  select * into prior from billing_candidate.sandbox_reconciliation_observations
    where expiry_payload_hash = p_hash;
  if found then
    if prior.transaction_id is distinct from p_transaction or prior.expires_at is distinct from p_expires
    then raise exception 'sandbox_reconciliation_conflict'; end if;
    return pg_catalog.jsonb_build_object('status', 'already_completed',
      'processed', prior.completed_events, 'entitlement', prior.entitlement_status);
  end if;

  if exists (
    select 1 from billing_candidate.notification_inbox i
    where i.environment = 'Sandbox' and i.original_transaction_id = p_original
      and i.kind = 'reconcile' and i.signed_at > terminal.signed_at
  ) then raise exception 'sandbox_subscription_snapshot_superseded'; end if;

  update billing_candidate.notification_inbox i
    set state = 'completed', attempts = i.attempts + 1, lease_token = null, lease_until = null
    where i.environment = 'Sandbox' and i.original_transaction_id = p_original
      and i.notification_id = any(batch.notification_ids) and i.kind = 'reconcile'
      and i.signed_at <= terminal.signed_at and i.state = 'queued';
  get diagnostics processed = row_count;
  if processed <> cardinality(batch.notification_ids)
  then raise exception 'sandbox_batch_incomplete'; end if;

  insert into billing_candidate.sandbox_reconciliation_observations
    (expiry_payload_hash, original_transaction_id, transaction_id, product_id,
      expires_at, apple_signed_at, observed_at, completed_events)
    values (p_hash, p_original, p_transaction, p_product, p_expires, p_signed, observed, processed);
  return pg_catalog.jsonb_build_object('status', 'completed', 'processed', processed, 'entitlement', 'expired');
end;
$$;

revoke all on function public.billing_sandbox_reconciliation_authorized(text)
  from public, anon, authenticated, service_role;
revoke all on function public.billing_commit_sandbox_expiry(text, uuid, text, text, text, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.billing_sandbox_reconciliation_authorized(text) to service_role;
grant execute on function public.billing_commit_sandbox_expiry(text, uuid, text, text, text, timestamptz, timestamptz) to service_role;
