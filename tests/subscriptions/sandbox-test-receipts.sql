-- Offline candidate; not a deployed migration. Only TEST receipt metadata.
create schema sandbox_notification_candidate;
revoke all on schema sandbox_notification_candidate from public,anon,authenticated,service_role;
grant usage on schema sandbox_notification_candidate to service_role;
create table sandbox_notification_candidate.receipts(
 notification_id uuid primary key,
 payload_hash text not null check(payload_hash ~ '^[a-f0-9]{64}$'),
 signed_at timestamptz not null check(isfinite(signed_at)),
 received_at timestamptz not null default clock_timestamp()
);
alter table sandbox_notification_candidate.receipts enable row level security;
revoke all on sandbox_notification_candidate.receipts from public,anon,authenticated,service_role;
create function sandbox_notification_candidate.record_test(p_id uuid,p_hash text,p_signed timestamptz)
returns text language plpgsql security definer set search_path='' as $$
declare prior sandbox_notification_candidate.receipts%rowtype;
begin
 if p_id is null or p_hash is null or p_hash !~ '^[a-f0-9]{64}$' or p_signed is null or not pg_catalog.isfinite(p_signed) or p_signed>clock_timestamp()+interval '60 seconds' then return 'conflict'; end if;
 insert into sandbox_notification_candidate.receipts(notification_id,payload_hash,signed_at) values(p_id,p_hash,p_signed) on conflict do nothing;
 if found then return 'stored'; end if;
 select * into prior from sandbox_notification_candidate.receipts where notification_id=p_id;
 if prior.payload_hash=p_hash and prior.signed_at=p_signed then return 'already_stored'; end if;
 return 'conflict';
end; $$;
revoke all on function sandbox_notification_candidate.record_test(uuid,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function sandbox_notification_candidate.record_test(uuid,text,timestamptz) to service_role;
