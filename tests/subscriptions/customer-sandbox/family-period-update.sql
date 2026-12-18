-- Staging V2 only. Change the test plan clock for Family Monthly, preserving existing grants.
-- Run in one transaction. Refuse an unexpected source, active window or release configuration.
begin;
set local lock_timeout='2s';
set local statement_timeout='10s';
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
  if md5(current_body) is distinct from 'f5d24656b1532d1df7477b1982780531'
    or billing_candidate.release_enabled() is distinct from false
    or (select enabled from billing_candidate.feature_enforcement_config where singleton) is distinct from false
    or (select enabled from billing_candidate.purchase_binding_config where singleton) is distinct from false
    or (select enabled from billing_candidate.grace_config where singleton) is distinct from false
    or exists(select from billing_candidate.customer_sandbox_window)
    or (select count(*) from billing_candidate.staging_sandbox_membership_fixture f
        join billing_candidate.customer_sandbox_receipts r on r.account_id=f.account_id
        where f.singleton and r.product_id='com.rfgforge.solapath.family.monthly'
          and r.purchased_at=timestamptz '2026-12-18 02:29:51+00'
          and r.expires_at=timestamptz '2026-12-18 02:59:51+00')<>1
  then raise exception 'Unexpected Sandbox state'; end if;
  candidate:=replace(current_body,$before$          and i.notification_type in ('SUBSCRIBED','DID_RENEW','EXPIRED','REVOKE'))))$before$,$after$          -- An early Sandbox renewal notice is not an effective period start.
          -- Never extend the verified period or give credit for a missing receipt.
          and (i.notification_type in ('SUBSCRIBED','EXPIRED','REVOKE')
            or (i.notification_type='DID_RENEW'
              and latest.product_id<>'com.rfgforge.solapath.family.monthly')))))$after$);
  if md5(candidate) is distinct from '62244828ac954beff4aa8db5c5a47efa' then raise exception 'Unexpected function body'; end if;
  execute format('create or replace function billing_candidate.customer_sandbox(p_account uuid,p_session uuid,p_proof jsonb)
    returns jsonb language plpgsql security definer set search_path=%L as %L','',candidate);
  if not exists(select from pg_proc where oid=target and proowner=original_owner and proacl is not distinct from original_acl
    and proconfig=array['search_path=""'] and prosecdef and md5(prosrc)='62244828ac954beff4aa8db5c5a47efa')
  then raise exception 'Function verification failed'; end if;
end $change$;
select md5(prosrc)='62244828ac954beff4aa8db5c5a47efa' as body_verified from pg_proc
 where oid='billing_candidate.customer_sandbox(uuid,uuid,jsonb)'::regprocedure;
commit;
