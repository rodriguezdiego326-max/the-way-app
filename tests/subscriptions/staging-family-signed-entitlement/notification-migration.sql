create table billing_candidate.staging_family_apple_sandbox_events (
  notification_id uuid primary key,
  payload_hash text not null check (payload_hash ~ '^[a-f0-9]{64}$'),
  notification_type text not null check (notification_type ~ '^[A-Z_]{1,64}$'),
  signed_at timestamptz not null,
  received_at timestamptz not null default statement_timestamp(),
  account_id uuid,
  original_transaction_id text,
  transaction_id text,
  expires_at timestamptz,
  revoked_at timestamptz,
  check (
    (notification_type = 'TEST' and account_id is null and original_transaction_id is null
      and transaction_id is null and expires_at is null and revoked_at is null)
    or
    (notification_type <> 'TEST' and account_id is not null
      and account_id = '38bd8279-0a13-462b-9563-45d5c830ea5d'::uuid
      and original_transaction_id is not null and original_transaction_id ~ '^[0-9]{1,30}$'
      and transaction_id is not null and transaction_id ~ '^[0-9]{1,30}$'
      and expires_at is not null)
  )
);

alter table billing_candidate.staging_family_apple_sandbox_events enable row level security;
revoke all on table billing_candidate.staging_family_apple_sandbox_events from public, anon, authenticated;
create index staging_family_apple_sandbox_events_by_lineage
  on billing_candidate.staging_family_apple_sandbox_events (original_transaction_id, signed_at desc)
  where original_transaction_id is not null;

create function public.billing_record_staging_family_apple_sandbox_event(
  p_id uuid,
  p_hash text,
  p_type text,
  p_signed timestamptz,
  p_account uuid,
  p_original text,
  p_transaction text,
  p_expires timestamptz,
  p_revoked timestamptz
) returns text
language plpgsql security definer set search_path to ''
as $function$
declare stored_hash text;
begin
  if p_id is null or p_hash is null or p_hash !~ '^[a-f0-9]{64}$'
      or p_type is null or p_type !~ '^[A-Z_]{1,64}$'
      or p_signed is null or p_signed > statement_timestamp() + interval '1 minute'
      or billing_candidate.release_enabled() is distinct from false
      or (select enabled from billing_candidate.feature_enforcement_config where singleton) is distinct from false
      or (select enabled from billing_candidate.purchase_binding_config where singleton) is distinct from false then
    return 'rejected';
  end if;

  if p_type = 'TEST' then
    if p_account is not null or p_original is not null or p_transaction is not null or p_expires is not null
        or p_revoked is not null then
      return 'rejected';
    end if;
  elsif p_account is distinct from '38bd8279-0a13-462b-9563-45d5c830ea5d'::uuid
      or p_original is null or p_original !~ '^[0-9]{1,30}$'
      or p_transaction is null or p_transaction !~ '^[0-9]{1,30}$'
      or p_expires is null then
    return 'rejected';
  end if;

  insert into billing_candidate.staging_family_apple_sandbox_events (
    notification_id, payload_hash, notification_type, signed_at, account_id,
    original_transaction_id, transaction_id, expires_at, revoked_at
  ) values (
    p_id, p_hash, p_type, p_signed, p_account, p_original, p_transaction, p_expires, p_revoked
  ) on conflict (notification_id) do nothing;
  if found then return 'stored'; end if;

  select e.payload_hash into stored_hash
  from billing_candidate.staging_family_apple_sandbox_events e
  where e.notification_id = p_id;

  if stored_hash = p_hash then return 'already_stored'; end if;
  return 'conflict';
end
$function$;

revoke all on function public.billing_record_staging_family_apple_sandbox_event(
  uuid, text, text, timestamptz, uuid, text, text, timestamptz, timestamptz
) from public, anon, authenticated;
grant execute on function public.billing_record_staging_family_apple_sandbox_event(
  uuid, text, text, timestamptz, uuid, text, text, timestamptz, timestamptz
) to service_role;
