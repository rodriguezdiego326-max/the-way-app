-- Owner-only regular SOLAPATH on Staging V2. Apply atomically.
do $guard$
begin
 if md5((select prosrc from pg_proc where oid='billing_candidate.recover_sandbox_status(uuid,uuid)'::regprocedure
     and proowner=current_user::regrole and prosecdef and proconfig=array['search_path=""'])) is distinct from '2758607330b033b7f895e19eeacae55d'
 or md5((select prosrc from pg_proc where oid='billing_candidate.customer_sandbox(uuid,uuid,jsonb)'::regprocedure)) is distinct from '62244828ac954beff4aa8db5c5a47efa'
 or md5((select prosrc from pg_proc where oid='billing_candidate.record_sandbox_retry(uuid,text,timestamptz,text,text,text,text,text)'::regprocedure)) is distinct from 'f2129637cc536215a6ba7a7410b2354b'
 or billing_candidate.release_enabled() is distinct from false
 or (select enabled from billing_candidate.feature_enforcement_config where singleton) is distinct from false
 or (select enabled from billing_candidate.purchase_binding_config where singleton) is distinct from false
 or (select enabled from billing_candidate.grace_config where singleton) is distinct from false
 or exists(select from billing_candidate.customer_sandbox_window)
 or (select count(*) from billing_candidate.staging_sandbox_membership_fixture where singleton)<>1
 then raise exception 'Unexpected Staging V2 configuration'; end if;
end $guard$;

create table billing_candidate.sandbox_family_grace(
 environment text not null default 'Sandbox' check(environment='Sandbox'),
 notification_id uuid not null,primary key(environment,notification_id),
 transaction_id text not null references billing_candidate.customer_sandbox_receipts(transaction_id) on delete cascade,
 renewal_signed timestamptz not null,deadline timestamptz not null,
 check(isfinite(renewal_signed) and isfinite(deadline) and deadline>renewal_signed),
 foreign key(environment,notification_id) references billing_candidate.sandbox_retry_evidence(environment,notification_id) on delete cascade
);
create index sandbox_family_grace_tx on billing_candidate.sandbox_family_grace(transaction_id);
alter table billing_candidate.sandbox_family_grace enable row level security;
revoke all on billing_candidate.sandbox_family_grace from public,anon,authenticated,service_role;

create function billing_candidate.record_family_grace(
 p_id uuid,p_hash text,p_signed timestamptz,p_type text,p_kind text,p_original text,p_transaction text,
 p_account uuid,p_purchase timestamptz,p_paid_end timestamptz,p_renewal_signed timestamptz,p_deadline timestamptz)
returns text language plpgsql security definer set search_path='' as $body$
declare outcome text;
begin
 outcome:=billing_candidate.record_sandbox_retry(p_id,p_hash,p_signed,p_type,p_kind,p_original,p_transaction,'grace');
 if outcome is null or outcome not in ('stored','already_stored') then return outcome; end if;
 if (p_deadline>greatest(statement_timestamp(),p_paid_end,p_renewal_signed,p_signed)
     and p_deadline<=p_paid_end+interval '2 hours'
     and p_signed>=p_paid_end-interval '60 seconds'
     and p_renewal_signed between p_signed-interval '60 seconds' and p_signed+interval '60 seconds'
     and p_renewal_signed<=statement_timestamp()+interval '60 seconds'
     and billing_candidate.release_enabled() is false
     and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
     and (select enabled from billing_candidate.purchase_binding_config where singleton) is false
     and (select enabled from billing_candidate.grace_config where singleton) is false
     and not exists(select from billing_candidate.customer_sandbox_window)
     and exists(select from billing_candidate.customer_sandbox_receipts r
       join billing_candidate.staging_sandbox_membership_fixture a using(account_id)
       where a.singleton and r.account_id=p_account and r.transaction_id=p_transaction
         and r.original_id=p_original and r.product_id='com.rfgforge.solapath.family.monthly'
         and r.purchased_at=p_purchase and r.expires_at=p_paid_end and not r.invalidated))
   is not true then return outcome; end if;
 insert into billing_candidate.sandbox_family_grace(notification_id,transaction_id,renewal_signed,deadline)
 values(p_id,p_transaction,p_renewal_signed,p_deadline) on conflict do nothing;
 if not exists(select from billing_candidate.sandbox_family_grace where notification_id=p_id
   and transaction_id=p_transaction and renewal_signed=p_renewal_signed and deadline=p_deadline)
 then raise exception 'Conflicting signed grace fields'; end if;
 return outcome;
end $body$;

create function public.billing_record_family_grace(
 p_id uuid,p_hash text,p_signed timestamptz,p_type text,p_kind text,p_original text,p_transaction text,
 p_account uuid,p_purchase timestamptz,p_paid_end timestamptz,p_renewal_signed timestamptz,p_deadline timestamptz)
returns text language sql security invoker set search_path='' as $body$
 select billing_candidate.record_family_grace(p_id,p_hash,p_signed,p_type,p_kind,p_original,p_transaction,
    p_account,p_purchase,p_paid_end,p_renewal_signed,p_deadline)
$body$;
revoke all on function billing_candidate.record_family_grace(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz,timestamptz),
 public.billing_record_family_grace(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function billing_candidate.record_family_grace(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz,timestamptz),
 public.billing_record_family_grace(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz,timestamptz) to service_role;

-- Called from the existing authenticated status path. No writes, no change to
-- paid dates. Fail closed on conflicting events or a changed account binding.
create function billing_candidate.family_grace_deadline(p_account uuid)
returns timestamptz language sql stable security invoker set search_path='' as $body$
 select case when count(*)=1 then min(g.deadline) end
 from billing_candidate.sandbox_family_grace g
 join billing_candidate.notification_inbox i using(environment,notification_id)
 join billing_candidate.sandbox_retry_evidence d using(environment,notification_id)
 join billing_candidate.customer_sandbox_receipts r on r.transaction_id=g.transaction_id
 join billing_candidate.staging_sandbox_membership_fixture a on a.singleton and a.account_id=r.account_id
 where r.account_id=p_account and r.product_id='com.rfgforge.solapath.family.monthly' and not r.invalidated
   and r.original_id=i.original_transaction_id and r.transaction_id=i.transaction_id
   and i.environment='Sandbox' and i.notification_type='DID_FAIL_TO_RENEW' and i.kind='reconcile' and d.phase='grace'
   and statement_timestamp()>=r.expires_at and statement_timestamp()<g.deadline
   and not exists(select from billing_candidate.customer_sandbox_receipts other
      where (other.original_id=r.original_id and other.account_id<>p_account)
         or (other.account_id=p_account and other.transaction_id<>r.transaction_id and other.purchased_at>=r.purchased_at))
   and not exists(select from billing_candidate.notification_inbox x
      where x.environment='Sandbox' and x.original_transaction_id=r.original_id and x.notification_id<>i.notification_id
        and ((x.transaction_id=r.transaction_id and x.notification_type in
              ('DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED','EXPIRED','REFUND','REFUND_REVERSED','REVOKE'))
          or (x.transaction_id is distinct from r.transaction_id and x.signed_at>=r.expires_at
              and x.notification_type in ('SUBSCRIBED','DID_RENEW','DID_FAIL_TO_RENEW','EXPIRED','REVOKE','GRACE_PERIOD_EXPIRED'))))
$body$;
revoke all on function billing_candidate.family_grace_deadline(uuid) from public,anon,authenticated,service_role;

-- Preserve the checked v2 writer and its grants. First try a signed successor.
-- A verified grace period can bridge a gap but never creates a receipt.
do $change$
declare
 target regprocedure:='billing_candidate.recover_sandbox_status(uuid,uuid)'::regprocedure;
 body text; original_acl aclitem[];
begin
 select prosrc,proacl into strict body,original_acl from pg_proc where oid=target and md5(prosrc)='2758607330b033b7f895e19eeacae55d';
 body:=replace(body,'applied jsonb;', 'applied jsonb; deadline timestamptz;');
 body:=replace(body,$old$and d.phase='retry'$old$,$new$and (d.phase='retry' or (d.phase='grace' and exists(
        select from billing_candidate.sandbox_family_grace g where g.notification_id=f.notification_id and g.transaction_id=r.transaction_id)))$new$);
 body:=replace(body,$old$dx.phase is distinct from 'retry'$old$,$new$coalesce(dx.phase,'') not in ('retry','grace') or (dx.phase='grace' and not exists(
             select from billing_candidate.sandbox_family_grace g where g.notification_id=x.notification_id and g.transaction_id=r.transaction_id))$new$);
 body:=replace(body,$old$x.notification_type in ('REFUND','REFUND_REVERSED','REVOKE','EXPIRED','GRACE_PERIOD_EXPIRED')$old$,
  $new$x.notification_type in ('REFUND','REFUND_REVERSED','REVOKE')
        or (x.notification_type in ('GRACE_PERIOD_EXPIRED','EXPIRED') and
           (x.transaction_id is distinct from r.transaction_id or x.signed_at>=n.signed_at
            or not exists(select from billing_candidate.sandbox_family_grace g where g.transaction_id=r.transaction_id)))$new$);
 body:=replace(body,'if proof is null then return status; end if;', $new$if proof is null then
   deadline:=billing_candidate.family_grace_deadline(p_account);
   if deadline is not null then
     return status || jsonb_build_object('plan','family','expiresAt',deadline,'basis','verified_sandbox_grace');
   end if;
   return status;
 end if;$new$);
 if md5(body) is distinct from 'c0b74c52d95818c8553f32fb0ffa54a1' or position('verified_sandbox_grace' in body)=0 or position('g.notification_id=f.notification_id' in body)=0
 then raise exception 'Unexpected Sandbox source'; end if;
 execute format('create or replace function billing_candidate.recover_sandbox_status(p_account uuid,p_session uuid)
   returns jsonb language plpgsql security definer set search_path=%L as %L','',body);
 if not exists(select from pg_proc where oid=target and proacl is not distinct from original_acl and prosecdef
   and proconfig=array['search_path=""'] and proowner=current_user::regrole and prosrc=body)
 then raise exception 'Unexpected Sandbox privileges'; end if;
end $change$;
