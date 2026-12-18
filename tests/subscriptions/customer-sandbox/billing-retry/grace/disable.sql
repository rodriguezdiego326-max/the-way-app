-- After reverting the receiver to v9, restore the v2 status body atomically.
-- Do not truncate proof or receipt history.
do $guard$
begin
 if md5((select prosrc from pg_proc where oid='billing_candidate.recover_sandbox_status(uuid,uuid)'::regprocedure)) is distinct from 'c0b74c52d95818c8553f32fb0ffa54a1'
 or exists(select from billing_candidate.sandbox_family_grace where deadline>statement_timestamp())
 then raise exception 'Unexpected source or unexpired grace evidence'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION billing_candidate.recover_sandbox_status(p_account uuid, p_session uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
drop function public.billing_record_family_grace(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz,timestamptz);
drop function billing_candidate.record_family_grace(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz,timestamptz);
drop function billing_candidate.family_grace_deadline(uuid);
