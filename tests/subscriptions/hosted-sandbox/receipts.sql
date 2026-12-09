-- Hosted staging candidate only; apply to an approved isolated environment.
-- Only TEST receipt metadata; no customer or entitlement tables.
create schema apple_sandbox_diagnostics;
revoke all on schema apple_sandbox_diagnostics from public,anon,authenticated,service_role;
grant usage on schema apple_sandbox_diagnostics to service_role;
create table apple_sandbox_diagnostics.receipts(
 notification_id uuid primary key,
 payload_hash text not null check(payload_hash ~ '^[a-f0-9]{64}$'),
 signed_at timestamptz not null check(isfinite(signed_at)),
 received_at timestamptz not null default clock_timestamp()
);
alter table apple_sandbox_diagnostics.receipts enable row level security;
revoke all on apple_sandbox_diagnostics.receipts from public,anon,authenticated,service_role;
create function apple_sandbox_diagnostics.record_test(p_id uuid,p_hash text,p_signed timestamptz)
returns text language plpgsql security definer set search_path='' as $$
declare prior apple_sandbox_diagnostics.receipts%rowtype;
begin
 if p_id is null or p_hash is null or p_hash !~ '^[a-f0-9]{64}$' or p_signed is null or not pg_catalog.isfinite(p_signed) or p_signed>clock_timestamp()+interval '60 seconds' then return 'conflict'; end if;
 insert into apple_sandbox_diagnostics.receipts(notification_id,payload_hash,signed_at) values(p_id,p_hash,p_signed) on conflict do nothing;
 if found then return 'stored'; end if;
 select * into prior from apple_sandbox_diagnostics.receipts where notification_id=p_id;
 if prior.payload_hash=p_hash and prior.signed_at=p_signed then return 'already_stored'; end if;
 return 'conflict';
end; $$;
revoke all on function apple_sandbox_diagnostics.record_test(uuid,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function apple_sandbox_diagnostics.record_test(uuid,text,timestamptz) to service_role;

-- API bridge uses invoker rights; private writer alone owns table access.
create function public.record_apple_sandbox_test_receipt(p_id uuid,p_hash text,p_signed timestamptz)
returns text language sql security invoker set search_path='' as $$
 select apple_sandbox_diagnostics.record_test(p_id,p_hash,p_signed);
$$;
revoke all on function public.record_apple_sandbox_test_receipt(uuid,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.record_apple_sandbox_test_receipt(uuid,text,timestamptz) to service_role;
