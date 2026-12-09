-- OFFLINE candidate: bounded production notification worker controls.
-- Reconciliation failures do not change entitlement. Keep unresolved events
-- for manual investigation rather than continually retrying them.
-- Add a new quarantine state without altering the base fixture constraints.
create table billing_candidate.notification_review (
 notification_id uuid primary key,
 environment text not null default 'Production' check(environment='Production'),
 reason text not null check(reason in ('unbound','review','exhausted')),
 recorded_at timestamptz not null default clock_timestamp(),
 foreign key(environment,notification_id) references billing_candidate.notification_inbox(environment,notification_id)
);
alter table billing_candidate.notification_review enable row level security;
revoke all on billing_candidate.notification_review from public,anon,authenticated,service_role;

create function billing_candidate.production_claim_notification()
returns table(notification_id uuid,original_transaction_id text,lease_token uuid,attempts integer)
language plpgsql security definer set search_path='' as $$
declare t timestamptz:=clock_timestamp();
begin
 if not billing_candidate.release_enabled() then return; end if;
 insert into billing_candidate.notification_review(notification_id,reason)
 select i.notification_id,'exhausted' from billing_candidate.notification_inbox i
 where i.environment='Production' and i.kind='reconcile' and i.attempts>=8
 and (i.state='queued' or (i.state='leased' and i.lease_until<=t))
 on conflict do nothing;
 return query
 with candidate as (
  select i.notification_id from billing_candidate.notification_inbox i
  where i.environment='Production' and i.kind='reconcile' and i.attempts<8
  and not exists(select 1 from billing_candidate.notification_review r where r.notification_id=i.notification_id)
  and ((i.state='queued' and i.available_at<=t) or (i.state='leased' and i.lease_until<=t))
  order by i.received_at,i.notification_id for update skip locked limit 1
 )
 update billing_candidate.notification_inbox i set state='leased',lease_token=gen_random_uuid(),lease_until=t+interval '5 minutes',attempts=i.attempts+1
 from candidate c where i.environment='Production' and i.notification_id=c.notification_id
 returning i.notification_id,i.original_transaction_id,i.lease_token,i.attempts;
end; $$;
create function billing_candidate.production_fail_notification(p_id uuid,p_lease uuid,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $$
declare t timestamptz:=clock_timestamp(); a integer;
begin
 if p_reason is null or p_reason not in ('retry','review','unbound') then return false; end if;
 update billing_candidate.notification_inbox i set state='queued',lease_token=null,lease_until=null,
 available_at=t+make_interval(secs=>least(3600,greatest(300,30*(1<<least(i.attempts,8)))))
 where i.environment='Production' and i.notification_id=p_id and i.state='leased' and i.lease_token=p_lease and i.lease_until>t returning i.attempts into a;
 if not found then return false; end if;
 if a>=8 or p_reason<>'retry' then
  insert into billing_candidate.notification_review(notification_id,reason) values(p_id,case when p_reason<>'retry' then p_reason else 'exhausted' end) on conflict do nothing;
 end if;
 return true;
end; $$;
create function billing_candidate.lookup_bound_owner(p_original text)
returns uuid language sql stable security definer set search_path='' as $$
 select l.account_id from billing_candidate.lineages l where l.original_transaction_id=p_original and billing_candidate.release_enabled()
$$;
revoke all on function billing_candidate.production_claim_notification(),billing_candidate.production_fail_notification(uuid,uuid,text),billing_candidate.lookup_bound_owner(text) from public,anon,authenticated,service_role;
grant execute on function billing_candidate.production_claim_notification(),billing_candidate.production_fail_notification(uuid,uuid,text),billing_candidate.lookup_bound_owner(text) to service_role;
