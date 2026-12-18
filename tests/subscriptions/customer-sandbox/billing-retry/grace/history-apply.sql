-- Staging V2 only. No checkout, production or identity changes.
do $change$
declare
  target regprocedure := 'billing_candidate.customer_sandbox(uuid,uuid,jsonb)'::regprocedure;
  current_body text;
  candidate text;
  original_acl aclitem[];
  original_owner oid;
begin
  select prosrc,proacl,proowner into strict current_body,original_acl,original_owner from pg_proc
    where oid=target and prokind='f' and prosecdef and proconfig=array['search_path=""']
    and proowner=current_user::regrole and not has_function_privilege('anon',oid,'EXECUTE')
    and not has_function_privilege('authenticated',oid,'EXECUTE')
    and has_function_privilege('service_role',oid,'EXECUTE');
  if md5(current_body) is distinct from '62244828ac954beff4aa8db5c5a47efa'
    or (select md5(prosrc) from pg_proc where oid='billing_candidate.recover_sandbox_status(uuid,uuid)'::regprocedure)
       is distinct from 'c0b74c52d95818c8553f32fb0ffa54a1'
    or billing_candidate.release_enabled() is distinct from false
    or (select enabled from billing_candidate.feature_enforcement_config where singleton) is distinct from false
    or (select enabled from billing_candidate.purchase_binding_config where singleton) is distinct from false
    or (select enabled from billing_candidate.grace_config where singleton) is distinct from false
    or exists(select from billing_candidate.customer_sandbox_window)
  then raise exception 'Unexpected Sandbox state'; end if;
  candidate:=replace(current_body,$before$      if not item.invalidated and item.expires_at<=moment then return jsonb_build_object('status','expired'); end if;$before$,$after$      if not item.invalidated and item.expires_at<=moment then
        -- Staging V2 only. A device may supply one missing paid interval
        -- between two verified receipts. A notice is never a receipt.
        if (
          item.product_id='com.rfgforge.solapath.family.monthly'
          and item.expires_at=item.purchased_at+interval '30 minutes'
          and item.expires_at>moment-interval '30 minutes'
          and item.signed_at>=item.purchased_at
          and not exists(select from billing_candidate.customer_sandbox_window)
          and not exists(select from billing_candidate.customer_sandbox_receipts r
            where (r.original_id=item.original_id and (r.account_id<>p_account or r.product_id<>item.product_id))
              or (r.account_id=p_account and r.expires_at>item.purchased_at and r.purchased_at<item.expires_at))
          and (select count(*)=1 and bool_and(r.original_id=item.original_id
              and r.product_id=item.product_id and not r.invalidated)
            from billing_candidate.customer_sandbox_receipts r
            where r.account_id=p_account and r.expires_at=item.purchased_at)
          and (select count(*)=1 and bool_and(r.original_id=item.original_id
              and r.product_id=item.product_id and not r.invalidated and r.purchased_at=item.expires_at
              and r.expires_at=item.expires_at+interval '30 minutes')
            from billing_candidate.customer_sandbox_receipts r
            where r.account_id=p_account and r.purchased_at>=item.expires_at)
          and (select count(*)=1 and bool_and(i.original_transaction_id=item.original_id
              and i.notification_type='DID_RENEW' and i.kind='reconcile' and d.notification_id is null
              and i.signed_at between item.purchased_at-interval '90 seconds' and item.purchased_at)
            from billing_candidate.notification_inbox i
            left join billing_candidate.sandbox_retry_evidence d using(environment,notification_id)
            where i.environment='Sandbox' and i.transaction_id=item.transaction_id)
          -- Null proof follows only the status path. A revoked or failed
          -- successor cannot qualify even if its paid end is in the future.
          and billing_candidate.customer_sandbox(p_account,p_session,null)
            @> '{"status":"available","plan":"family","checkoutEnabled":false}'::jsonb
        ) is distinct from true then return jsonb_build_object('status','expired'); end if;
      end if;$after$);
  if md5(candidate) is distinct from '032f62de1606e5c944126790c38a6fcb' then raise exception 'Unexpected function body'; end if;
  execute format('create or replace function billing_candidate.customer_sandbox(p_account uuid,p_session uuid,p_proof jsonb)
    returns jsonb language plpgsql security definer set search_path=%L as %L','',candidate);
  if not exists(select from pg_proc where oid=target and proowner=original_owner and proacl is not distinct from original_acl
    and proconfig=array['search_path=""'] and prosecdef and md5(prosrc)='032f62de1606e5c944126790c38a6fcb')
  then raise exception 'Function verification failed'; end if;
end $change$;
