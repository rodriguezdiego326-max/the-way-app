-- ISOLATED TEST CANDIDATE ONLY. Not a production migration or webhook.
-- Input must originate from the independently verified notification policy.
-- No functions in this file update paid entitlements.
create table billing_candidate.notification_inbox (
  environment text not null check (environment in ('Production','Sandbox')),
  notification_id uuid not null,
  payload_hash text not null check (payload_hash ~ '^[a-f0-9]{64}$'),
  signed_at timestamptz not null check (isfinite(signed_at)),
  notification_type text not null check (notification_type ~ '^[A-Z_]{1,64}$'),
  kind text not null check (kind in ('reconcile','test','manual_review')),
  original_transaction_id text check (original_transaction_id ~ '^[0-9]{1,30}$'),
  transaction_id text check (transaction_id ~ '^[0-9]{1,30}$'),
  received_at timestamptz not null default clock_timestamp(),
  state text not null check (state in ('queued','leased','completed','recorded','review')),
  available_at timestamptz not null default clock_timestamp(),
  attempts integer not null default 0 check (attempts >= 0),
  lease_token uuid,
  lease_until timestamptz,
  primary key (environment,notification_id),
  check ((kind='reconcile' and original_transaction_id is not null and transaction_id is not null
          and state in ('queued','leased','completed')) or
         (kind='test' and original_transaction_id is null and transaction_id is null and state='recorded') or
         (kind='manual_review' and original_transaction_id is null and transaction_id is null and state='review')),
  check ((state='leased' and lease_token is not null and lease_until is not null) or
         (state<>'leased' and lease_token is null and lease_until is null))
);
create index notification_inbox_work_idx on billing_candidate.notification_inbox(environment,state,available_at,received_at);
alter table billing_candidate.notification_inbox enable row level security;
revoke all on billing_candidate.notification_inbox from public,anon,authenticated,service_role;

create function billing_candidate.record_notification(
 p_environment text,p_id uuid,p_hash text,p_signed timestamptz,p_type text,p_kind text,
 p_original text,p_transaction text
) returns text language plpgsql security definer set search_path='' as $$
declare old billing_candidate.notification_inbox%rowtype;
begin
 if p_environment is null or p_environment not in ('Production','Sandbox')
 or p_id is null or p_hash is null or p_hash !~ '^[a-f0-9]{64}$'
 or p_signed is null or not pg_catalog.isfinite(p_signed)
 or p_signed > pg_catalog.clock_timestamp()+interval '60 seconds'
 or p_type is null or p_type !~ '^[A-Z_]{1,64}$'
 or p_kind is null or p_kind not in ('reconcile','test','manual_review')
 or (p_kind='reconcile' and (p_original is null or p_original !~ '^[0-9]{1,30}$'
                           or p_transaction is null or p_transaction !~ '^[0-9]{1,30}$'))
 or (p_kind<>'reconcile' and (p_original is not null or p_transaction is not null))
 then return 'conflict'; end if;
 insert into billing_candidate.notification_inbox
 (environment,notification_id,payload_hash,signed_at,notification_type,kind,
 original_transaction_id,transaction_id,state)
 values(p_environment,p_id,p_hash,p_signed,p_type,p_kind,p_original,p_transaction,
 case p_kind when 'reconcile' then 'queued' when 'test' then 'recorded' else 'review' end)
 on conflict do nothing;
 if found then return 'stored'; end if;
 select * into old from billing_candidate.notification_inbox
 where environment=p_environment and notification_id=p_id;
 if (old.payload_hash,old.signed_at,old.notification_type,old.kind,old.original_transaction_id,old.transaction_id)
 is not distinct from (p_hash,p_signed,p_type,p_kind,p_original,p_transaction)
 then return 'already_stored'; end if;
 return 'conflict';
end; $$;

-- Leases fence concurrent or abandoned work. Only reconciliation items can
-- be claimed, and only for the requested environment. No entitlement mutation.
create function billing_candidate.claim_notification(p_environment text)
returns table(notification_id uuid,original_transaction_id text,transaction_id text,lease_token uuid,attempts integer)
language plpgsql security definer set search_path='' as $$
declare v_now timestamptz:=pg_catalog.clock_timestamp();
begin
 if p_environment is null or p_environment not in ('Production','Sandbox') then
 raise exception 'invalid_environment'; end if;
 return query
 with candidate as (
   select i.notification_id from billing_candidate.notification_inbox i
   where i.environment=p_environment and i.kind='reconcile'
   and ((i.state='queued' and i.available_at<=v_now)
     or (i.state='leased' and i.lease_until<=v_now))
   order by i.received_at,i.notification_id
   for update skip locked limit 1
 )
 update billing_candidate.notification_inbox i set state='leased',
 lease_token=pg_catalog.gen_random_uuid(),lease_until=v_now+interval '5 minutes',
 attempts=i.attempts+1
 from candidate c where i.environment=p_environment and i.notification_id=c.notification_id
 returning i.notification_id,i.original_transaction_id,i.transaction_id,i.lease_token,i.attempts;
end; $$;

-- Success must be supplied only after the future reconciliation worker has
-- durably completed its verified status write. Failure schedules retry.
-- Expired or replaced leases cannot acknowledge newer work.
create function billing_candidate.finish_notification(
 p_environment text,p_id uuid,p_lease uuid,p_success boolean
) returns boolean language plpgsql security definer set search_path='' as $$
declare v_now timestamptz:=pg_catalog.clock_timestamp();
begin
 if p_success is null or p_id is null or p_lease is null then return false; end if;
 update billing_candidate.notification_inbox i set
 state=case when p_success then 'completed' else 'queued' end,
 available_at=case when p_success then v_now else v_now+interval '60 seconds' end,
 lease_token=null,lease_until=null
 where i.environment=p_environment and i.notification_id=p_id and i.state='leased'
 and i.lease_token=p_lease and i.lease_until>v_now;
 return found;
end; $$;
revoke all on function billing_candidate.record_notification(text,uuid,text,timestamptz,text,text,text,text) from public,anon,authenticated,service_role;
revoke all on function billing_candidate.claim_notification(text) from public,anon,authenticated,service_role;
revoke all on function billing_candidate.finish_notification(text,uuid,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function billing_candidate.record_notification(text,uuid,text,timestamptz,text,text,text,text) to service_role;
grant execute on function billing_candidate.claim_notification(text) to service_role;
grant execute on function billing_candidate.finish_notification(text,uuid,uuid,boolean) to service_role;
