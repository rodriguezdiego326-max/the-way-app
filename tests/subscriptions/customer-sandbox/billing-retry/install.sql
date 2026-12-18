-- SOLAPATH Staging V2. Evidence only. No changes to existing access decisions.
do $guard$
begin
  if md5(pg_get_functiondef('billing_candidate.record_notification(text,uuid,text,timestamptz,text,text,text,text)'::regprocedure)) is distinct from 'ddedb0130c34042efcea9a8bf2ee7f5b'
    or md5(pg_get_functiondef('public.billing_record_sandbox_lifecycle(uuid,text,timestamptz,text,text,text,text)'::regprocedure)) is distinct from '2e3887acd50a428001b8bffb33b0e7dc'
    or billing_candidate.release_enabled() is distinct from false
    or (select enabled from billing_candidate.purchase_binding_config where singleton) is distinct from false
    or (select enabled from billing_candidate.feature_enforcement_config where singleton) is distinct from false
    or (select enabled from billing_candidate.grace_config where singleton) is distinct from false
    or exists(select from billing_candidate.customer_sandbox_window)
    or not exists(select from billing_candidate.staging_sandbox_membership_fixture where singleton)
  then raise exception 'Unexpected staging state'; end if;
end $guard$;

create table billing_candidate.sandbox_retry_evidence (
  environment text not null default 'Sandbox' check(environment='Sandbox'),
  notification_id uuid not null,
  phase text not null check(phase in ('retry','grace','recovery')),
  primary key(environment,notification_id),
  foreign key(environment,notification_id) references billing_candidate.notification_inbox(environment,notification_id) on delete cascade
);
alter table billing_candidate.sandbox_retry_evidence enable row level security;
revoke all on billing_candidate.sandbox_retry_evidence from public,anon,authenticated,service_role;

-- Delegate deduplication and lineage checks to the unchanged Sandbox inbox.
-- Exactly one phase per authenticated event. Never store the signed payload here.
create function billing_candidate.record_sandbox_retry(p_id uuid,p_hash text,p_signed timestamptz,
 p_type text,p_kind text,p_original text,p_transaction text,p_phase text)
returns text language plpgsql security definer set search_path='' as $body$
declare
  outcome text;
begin
  if (p_kind='reconcile' and (
      (p_type='DID_FAIL_TO_RENEW' and p_phase in ('retry','grace')) or
      (p_type='DID_RENEW' and p_phase='recovery'))) is distinct from true
  then return 'conflict'; end if;
  outcome:=public.billing_record_sandbox_lifecycle(p_id,p_hash,p_signed,p_type,p_kind,p_original,p_transaction);
  if outcome in ('stored','already_stored') then
    insert into billing_candidate.sandbox_retry_evidence(notification_id,phase)
      values(p_id,p_phase) on conflict do nothing;
    if not exists(select from billing_candidate.sandbox_retry_evidence
       where environment='Sandbox' and notification_id=p_id and phase=p_phase)
    then raise exception 'Inconsistent Sandbox retry evidence'; end if;
  end if;
  return outcome;
end $body$;

create function public.billing_record_sandbox_retry(p_id uuid,p_hash text,p_signed timestamptz,
 p_type text,p_kind text,p_original text,p_transaction text,p_phase text)
returns text language sql security invoker set search_path='' as $body$
  select billing_candidate.record_sandbox_retry(p_id,p_hash,p_signed,p_type,p_kind,p_original,p_transaction,p_phase)
$body$;
revoke all on function billing_candidate.record_sandbox_retry(uuid,text,timestamptz,text,text,text,text,text),
  public.billing_record_sandbox_retry(uuid,text,timestamptz,text,text,text,text,text) from public,anon,authenticated;
grant execute on function billing_candidate.record_sandbox_retry(uuid,text,timestamptz,text,text,text,text,text),
  public.billing_record_sandbox_retry(uuid,text,timestamptz,text,text,text,text,text) to service_role;
