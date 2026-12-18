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
    or billing_candidate.release_enabled() is distinct from false
    or (select enabled from billing_candidate.feature_enforcement_config where singleton) is distinct from false
    or (select enabled from billing_candidate.purchase_binding_config where singleton) is distinct from false
    or (select enabled from billing_candidate.grace_config where singleton) is distinct from false
    or exists(select from billing_candidate.customer_sandbox_window)
  then raise exception 'Unexpected Sandbox state'; end if;
  candidate:=replace(current_body,$before$      if not item.invalidated and item.expires_at<=moment then return jsonb_build_object('status','expired'); end if;$before$,$after$      if not item.invalidated and item.expires_at<=moment then
        -- Build 362. Accept a verified device proof only in a known historical
        -- gap of this closed series. No event alone can create a receipt.
        if (
          item.product_id='com.rfgforge.solapath.family.monthly'
          and item.purchased_at in (timestamptz '2026-12-18 01:59:51+00',timestamptz '2026-12-18 05:59:51+00')
          and item.expires_at=item.purchased_at+interval '30 minutes'
          and item.signed_at>=item.purchased_at
          and moment>=timestamptz '2026-12-18 06:59:51+00'
          and moment<timestamptz '2026-12-19 06:00:00+00'
          and not exists(select from billing_candidate.customer_sandbox_window)
          and not exists(select from billing_candidate.customer_sandbox_receipts r
            where r.account_id=p_account and (r.expires_at>moment or r.purchased_at=item.purchased_at))
          and exists(select from billing_candidate.notification_inbox i
            where i.environment='Sandbox' and i.original_transaction_id=item.original_id
              and i.transaction_id=item.transaction_id and i.notification_type='DID_RENEW'
              and i.signed_at between item.purchased_at-interval '90 seconds' and item.purchased_at)
          and not exists(select from billing_candidate.notification_inbox i
            where i.environment='Sandbox' and i.original_transaction_id=item.original_id
              and i.transaction_id=item.transaction_id and i.notification_type in ('REVOKE','REFUND'))
          and exists(select from billing_candidate.customer_sandbox_receipts r
            where r.account_id=p_account and r.original_id=item.original_id and r.product_id=item.product_id
              and not r.invalidated and r.expires_at=item.purchased_at)
          and exists(select from billing_candidate.customer_sandbox_receipts r
            where r.account_id=p_account and r.original_id=item.original_id and r.product_id=item.product_id
              and not r.invalidated and r.purchased_at=item.expires_at)
          and exists(select from billing_candidate.customer_sandbox_receipts r
            join billing_candidate.notification_inbox i on i.transaction_id=r.transaction_id
              and i.original_transaction_id=r.original_id
            where r.account_id=p_account and r.product_id=item.product_id and r.original_id=item.original_id
              and r.purchased_at=timestamptz '2026-12-18 06:29:51+00'
              and r.expires_at=timestamptz '2026-12-18 06:59:51+00'
              and i.environment='Sandbox' and i.notification_type='EXPIRED' and i.signed_at>=r.purchased_at)
        ) is distinct from true then return jsonb_build_object('status','expired'); end if;
      end if;$after$);
  if md5(candidate) is distinct from '8edd9ac1a421fdd47c788c5f9718f8e7' then raise exception 'Unexpected function body'; end if;
  execute format('create or replace function billing_candidate.customer_sandbox(p_account uuid,p_session uuid,p_proof jsonb)
    returns jsonb language plpgsql security definer set search_path=%L as %L','',candidate);
  if not exists(select from pg_proc where oid=target and proowner=original_owner and proacl is not distinct from original_acl
    and proconfig=array['search_path=""'] and prosecdef and md5(prosrc)='8edd9ac1a421fdd47c788c5f9718f8e7')
  then raise exception 'Function verification failed'; end if;
end $change$;
