-- REVIEW LAB ONLY: pinned, reviewed source-derived writer, verified against Staging catalog after replacing the fixture UUID.
DO $$ BEGIN IF current_database()<>'solapath_multilineage_lab' THEN RAISE EXCEPTION 'disposable lab required'; END IF; END $$;
CREATE OR REPLACE FUNCTION billing_candidate.check_active_session(p_account uuid, p_session uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select exists(select 1 from auth.sessions s join auth.users u on u.id=s.user_id
 where s.id=p_session and s.user_id=p_account and (s.not_after is null or s.not_after>statement_timestamp())
 and (u.banned_until is null or u.banned_until<=statement_timestamp()) and u.deleted_at is null)
$function$;

CREATE OR REPLACE FUNCTION billing_candidate.release_enabled()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce((select enabled from billing_candidate.purchase_binding_config where singleton),false)
$function$;

CREATE OR REPLACE FUNCTION billing_candidate.customer_sandbox(p_account uuid, p_session uuid, p_proof jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  moment timestamptz:=statement_timestamp();
  item billing_candidate.customer_sandbox_receipts%rowtype;
  prior billing_candidate.customer_sandbox_receipts%rowtype;
  latest billing_candidate.customer_sandbox_receipts%rowtype;
  result text:='available';
  plan text:='free';
  can_buy boolean:=false;
  valid_until timestamptz;
begin
  if p_account is distinct from 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid or
     not exists(select from auth.users u join billing_candidate.staging_sandbox_membership_fixture f
       on f.account_id=u.id where f.singleton and u.id=p_account
       and u.raw_app_meta_data->>'solapath_fixture'='staging-family-expiry-v1')
     or billing_candidate.check_active_session(p_account,p_session) is distinct from true
     or billing_candidate.release_enabled() is distinct from false
     or (select enabled from billing_candidate.purchase_binding_config where singleton) is distinct from false
     or (select enabled from billing_candidate.feature_enforcement_config where singleton) is distinct from false
     or (select enabled from billing_candidate.grace_config where singleton) is distinct from false
  then return jsonb_build_object('status','denied'); end if;

  if p_proof is not null then
    if jsonb_typeof(p_proof) is distinct from 'object'
      or p_proof->>'environment' is distinct from 'Sandbox'
      or p_proof->>'bundleId' is distinct from 'com.rfgforge.solapath'
      or p_proof->>'account' is distinct from p_account::text
      or jsonb_typeof(p_proof->'invalidated') is distinct from 'boolean'
    then return jsonb_build_object('status','rejected'); end if;
    item.account_id:=p_account;
    item.original_id:=p_proof->>'original';
    item.transaction_id:=p_proof->>'transaction';
    item.product_id:=p_proof->>'product';
    item.purchased_at:=(p_proof->>'purchased')::timestamptz;
    item.expires_at:=(p_proof->>'expires')::timestamptz;
    item.signed_at:=(p_proof->>'signed')::timestamptz;
    item.invalidated:=(p_proof->>'invalidated')::boolean;
    if item.purchased_at>moment or item.signed_at>moment+interval '60 seconds'
    then return jsonb_build_object('status','rejected'); end if;
    -- One allowlisted principal. Serialize retries and preserve terminal decisions.
    perform pg_advisory_xact_lock(732604, 1701);
    select * into prior from billing_candidate.customer_sandbox_receipts where transaction_id=item.transaction_id;
    if found then
      if (prior.account_id,prior.original_id,prior.product_id,prior.purchased_at,prior.expires_at)
          is distinct from (item.account_id,item.original_id,item.product_id,item.purchased_at,item.expires_at)
      then return jsonb_build_object('status','conflict'); end if;
      if item.invalidated and not prior.invalidated then
        update billing_candidate.customer_sandbox_receipts set invalidated=true,
          signed_at=greatest(signed_at,item.signed_at) where transaction_id=item.transaction_id;
      end if;
      result:='already_recorded';
    else
      if not item.invalidated and item.expires_at<=moment then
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
      end if;
      insert into billing_candidate.customer_sandbox_receipts
        (transaction_id,original_id,account_id,product_id,purchased_at,expires_at,signed_at,invalidated)
        values(item.transaction_id,item.original_id,item.account_id,item.product_id,item.purchased_at,
          item.expires_at,item.signed_at,item.invalidated);
      result:='recorded';
    end if;
  end if;
  select * into latest from billing_candidate.customer_sandbox_receipts
    where account_id=p_account order by purchased_at desc,signed_at desc,transaction_id desc limit 1;
  -- Never fall back to an older plan after expiry, upgrade or refund.
  if found and not latest.invalidated and latest.expires_at>moment
    and not exists(select from billing_candidate.customer_sandbox_receipts r
      where r.account_id=p_account and r.purchased_at=latest.purchased_at and r.transaction_id<>latest.transaction_id)
    and not exists(select from billing_candidate.notification_inbox i
      where i.environment='Sandbox' and i.original_transaction_id=latest.original_id
      and ((i.transaction_id=latest.transaction_id and i.notification_type in
        ('REFUND','REVOKE','EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED'))
        or (i.transaction_id is distinct from latest.transaction_id and i.signed_at>=latest.purchased_at
          -- An early Sandbox renewal notice is not an effective period start.
          -- Never extend the verified period or give credit for a missing receipt.
          and (i.notification_type in ('SUBSCRIBED','EXPIRED','REVOKE')
            or (i.notification_type='DID_RENEW'
              and latest.product_id<>'com.rfgforge.solapath.family.monthly')))))
  then
    plan:=case when latest.product_id like 'com.rfgforge.solapath.family.%' then 'family' else 'personal_plus' end;
    valid_until:=latest.expires_at;
  end if;
  select exists(select from billing_candidate.customer_sandbox_window
    where singleton and opens_at<=moment and closes_at>moment) into can_buy;
  return jsonb_build_object('status',result,'plan',plan,'checkoutEnabled',can_buy,
    'transactionId',item.transaction_id,'expiresAt',valid_until,'evaluatedAt',moment);
end $function$;

REVOKE ALL ON FUNCTION billing_candidate.customer_sandbox(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
