-- Staging V2 only. Run atomically after verifying both deployed sources.
do $guard$
begin
 if md5((select prosrc from pg_proc where oid='billing_candidate.customer_sandbox(uuid,uuid,jsonb)'::regprocedure)) is distinct from '62244828ac954beff4aa8db5c5a47efa'
 or md5((select prosrc from pg_proc where oid='billing_candidate.record_sandbox_retry(uuid,text,timestamptz,text,text,text,text,text)'::regprocedure)) is distinct from 'f2129637cc536215a6ba7a7410b2354b'
 or md5(pg_get_functiondef('billing_candidate.record_notification(text,uuid,text,timestamptz,text,text,text,text)'::regprocedure)) is distinct from 'ddedb0130c34042efcea9a8bf2ee7f5b'
 or billing_candidate.release_enabled() is distinct from false
 or (select enabled from billing_candidate.purchase_binding_config where singleton) is distinct from false
 or (select enabled from billing_candidate.feature_enforcement_config where singleton) is distinct from false
 or (select enabled from billing_candidate.grace_config where singleton) is distinct from false
 or exists(select from billing_candidate.customer_sandbox_window)
 or (select count(*) from billing_candidate.staging_sandbox_membership_fixture where singleton)<>1
 then raise exception 'Unexpected Sandbox configuration'; end if;
end $guard$;

-- No signed payload, account token or grant. The prior receipt fixes ownership.
create table billing_candidate.sandbox_recovery_proofs(
 environment text not null default 'Sandbox' check(environment='Sandbox'),
 notification_id uuid not null,
 primary key(environment,notification_id),
 prior_transaction text not null references billing_candidate.customer_sandbox_receipts(transaction_id) on delete cascade,
 purchased_at timestamptz not null, expires_at timestamptz not null, signed_at timestamptz not null,
 check(isfinite(purchased_at) and isfinite(expires_at) and isfinite(signed_at)
       and purchased_at<=signed_at and signed_at<expires_at),
 foreign key(environment,notification_id) references billing_candidate.sandbox_retry_evidence(environment,notification_id) on delete cascade
);
create index sandbox_recovery_prior_idx on billing_candidate.sandbox_recovery_proofs(prior_transaction);
alter table billing_candidate.sandbox_recovery_proofs enable row level security;
revoke all on billing_candidate.sandbox_recovery_proofs from public,anon,authenticated,service_role;

create function billing_candidate.record_sandbox_recovery(
 p_id uuid,p_hash text,p_signed timestamptz,p_type text,p_kind text,p_original text,p_transaction text,
 p_account uuid,p_purchase timestamptz,p_expires timestamptz,p_tx_signed timestamptz)
returns text language plpgsql security definer set search_path='' as $body$
declare outcome text; previous billing_candidate.customer_sandbox_receipts%rowtype;
begin
 outcome:=billing_candidate.record_sandbox_retry(p_id,p_hash,p_signed,p_type,p_kind,p_original,p_transaction,'recovery');
 if outcome is null or outcome not in ('stored','already_stored') then return outcome; end if;
 if (isfinite(p_purchase) and isfinite(p_expires) and isfinite(p_tx_signed)
     and p_purchase<=least(statement_timestamp(),p_signed,p_tx_signed)
     and p_tx_signed<=least(statement_timestamp(),p_signed)+interval '60 seconds'
     and p_expires>greatest(statement_timestamp(),p_tx_signed)
     and billing_candidate.release_enabled() is false
     and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
     and (select enabled from billing_candidate.purchase_binding_config where singleton) is false
     and (select enabled from billing_candidate.grace_config where singleton) is false
     and not exists(select from billing_candidate.customer_sandbox_window)) is not true then return outcome; end if;
 select r.* into previous from billing_candidate.customer_sandbox_receipts r
 join billing_candidate.staging_sandbox_membership_fixture f using(account_id)
 where f.singleton and r.account_id=p_account
 order by r.purchased_at desc,r.signed_at desc,r.transaction_id desc limit 1;
 if not found or previous.invalidated or previous.product_id<>'com.rfgforge.solapath.family.monthly'
   or previous.original_id<>p_original or previous.transaction_id=p_transaction or previous.expires_at>p_purchase
   or exists(select from billing_candidate.customer_sandbox_receipts s
        where s.original_id=p_original and s.account_id<>p_account)
 then return outcome; end if;
 insert into billing_candidate.sandbox_recovery_proofs(notification_id,prior_transaction,purchased_at,expires_at,signed_at)
 values(p_id,previous.transaction_id,p_purchase,p_expires,p_tx_signed) on conflict do nothing;
 if not exists(select from billing_candidate.sandbox_recovery_proofs where notification_id=p_id
   and prior_transaction=previous.transaction_id and purchased_at=p_purchase and expires_at=p_expires and signed_at=p_tx_signed)
 then raise exception 'Conflicting recovery proof'; end if;
 return outcome;
end $body$;

-- Only an authenticated status request can present an already verified proof
-- to the existing receipt writer. Read-only audits continue to use the old RPC.
create function billing_candidate.recover_sandbox_status(p_account uuid,p_session uuid)
returns jsonb language plpgsql security definer set search_path='' as $body$
declare status jsonb; proof jsonb; applied jsonb;
begin
 perform pg_advisory_xact_lock(732604,1701);
 status:=billing_candidate.customer_sandbox(p_account,p_session,null);
 if (status @> '{"status":"available","plan":"free","checkoutEnabled":false}'::jsonb) is not true
    or exists(select from billing_candidate.customer_sandbox_window) then return status; end if;
 with candidates as (
   select jsonb_build_object('environment','Sandbox','bundleId','com.rfgforge.solapath',
      'account',p_account,'product',r.product_id,'original',r.original_id,'transaction',n.transaction_id,
      'purchased',p.purchased_at,'expires',p.expires_at,'signed',p.signed_at,'invalidated',false) as sample
   from billing_candidate.sandbox_recovery_proofs p
   join billing_candidate.notification_inbox n using(environment,notification_id)
   join billing_candidate.sandbox_retry_evidence e using(environment,notification_id)
   join billing_candidate.customer_sandbox_receipts r on r.transaction_id=p.prior_transaction
   where n.environment='Sandbox' and n.kind='reconcile' and n.notification_type='DID_RENEW' and e.phase='recovery'
     and n.original_transaction_id=r.original_id and n.transaction_id<>r.transaction_id
     and r.account_id=p_account and not r.invalidated and r.product_id='com.rfgforge.solapath.family.monthly'
     and r.expires_at<=p.purchased_at and p.purchased_at<=statement_timestamp() and p.expires_at>statement_timestamp()
     and not exists(select from billing_candidate.customer_sandbox_receipts s
       where s.transaction_id=n.transaction_id or (s.original_id=r.original_id and s.account_id<>p_account)
         or (s.account_id=p_account and s.transaction_id<>r.transaction_id and s.purchased_at>=r.purchased_at))
     and exists(select from billing_candidate.notification_inbox f join billing_candidate.sandbox_retry_evidence d
       using(environment,notification_id) where f.environment='Sandbox' and f.kind='reconcile'
       and f.notification_type='DID_FAIL_TO_RENEW' and d.phase='retry'
       and f.original_transaction_id=r.original_id and f.transaction_id=r.transaction_id
       and f.signed_at between r.purchased_at and n.signed_at)
     and not exists(select from billing_candidate.notification_inbox x
       left join billing_candidate.sandbox_retry_evidence dx using(environment,notification_id)
       where x.environment='Sandbox' and x.original_transaction_id=r.original_id
       and (x.transaction_id in (r.transaction_id,n.transaction_id) or x.signed_at>=r.expires_at)
       and (x.notification_type in ('REFUND','REFUND_REVERSED','REVOKE','EXPIRED','GRACE_PERIOD_EXPIRED')
         or (x.notification_type='DID_FAIL_TO_RENEW' and
           (dx.phase is distinct from 'retry' or x.transaction_id<>r.transaction_id or x.signed_at>n.signed_at))
         or (x.notification_type in ('DID_RENEW','SUBSCRIBED') and x.transaction_id not in (r.transaction_id,n.transaction_id))))
 )
 select case when count(*)=1 then (jsonb_agg(sample)->0) end into proof from candidates;
 if proof is null then return status; end if;
 applied:=billing_candidate.customer_sandbox(p_account,p_session,proof);
 if applied->>'status' is distinct from 'recorded' then return status; end if;
 return billing_candidate.customer_sandbox(p_account,p_session,null);
end $body$;

create function public.billing_record_sandbox_recovery(
 p_id uuid,p_hash text,p_signed timestamptz,p_type text,p_kind text,p_original text,p_transaction text,
 p_account uuid,p_purchase timestamptz,p_expires timestamptz,p_tx_signed timestamptz)
returns text language sql security invoker set search_path='' as $$
 select billing_candidate.record_sandbox_recovery(p_id,p_hash,p_signed,p_type,p_kind,p_original,p_transaction,
  p_account,p_purchase,p_expires,p_tx_signed)
$$;
create function public.billing_recover_sandbox_status(p_account uuid,p_session uuid)
returns jsonb language sql security invoker set search_path='' as $$
 select billing_candidate.recover_sandbox_status(p_account,p_session)
$$;
revoke all on function billing_candidate.record_sandbox_recovery(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz),
 public.billing_record_sandbox_recovery(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz),
 billing_candidate.recover_sandbox_status(uuid,uuid),
 public.billing_recover_sandbox_status(uuid,uuid) from public,anon,authenticated;
grant execute on function billing_candidate.record_sandbox_recovery(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz),
 public.billing_record_sandbox_recovery(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz),
 billing_candidate.recover_sandbox_status(uuid,uuid),
 public.billing_recover_sandbox_status(uuid,uuid) to service_role;
