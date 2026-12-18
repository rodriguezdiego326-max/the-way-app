-- Revert only this rehearsal after comparing the installed body and the new device receipt.
do $$
begin
 if (select md5(prosrc) from pg_proc where oid='billing_candidate.customer_sandbox(uuid,uuid,jsonb)'::regprocedure)
    is distinct from '04decba84be06c2b359932e8ee7b3583' or (select md5(prosrc) from pg_proc where oid='billing_candidate.accept_customer_period(jsonb)'::regprocedure)
    is distinct from '2aba9b1fc005260b448ba096d7c4209a' then raise exception 'source changed'; end if;
end $$;
create or replace function billing_candidate.customer_sandbox(p_account uuid,p_session uuid,p_proof jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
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
  if p_account is distinct from '38bd8279-0a13-462b-9563-45d5c830ea5d'::uuid or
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
      if not item.invalidated and item.expires_at<=moment then return jsonb_build_object('status','expired'); end if;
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
end $$;


create or replace function billing_candidate.accept_customer_period(proof jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare
  b timestamptz:=(proof->>'starts')::timestamptz;
  e timestamptz:=(proof->>'ends')::timestamptz;
  nid uuid:=(proof->>'notice')::uuid;
begin
  perform pg_advisory_xact_lock(732604,1701);
  if b is distinct from timestamptz '2026-12-18 05:29:51+00'
    or statement_timestamp()<b-interval '60 seconds' or statement_timestamp()>=b+interval '2 minutes'
    or e is null or e<=statement_timestamp()
    or proof->>'environment' is distinct from 'Sandbox'
    or proof->>'account' is distinct from '38bd8279-0a13-462b-9563-45d5c830ea5d'
    or proof->>'product' is distinct from 'com.rfgforge.solapath.family.monthly'
    or not exists(select from billing_candidate.notification_inbox i
      where i.environment='Sandbox' and i.notification_id=nid and i.payload_hash=proof->>'hash'
        and i.signed_at=(proof->>'signed')::timestamptz and i.transaction_id=proof->>'transaction'
        and i.original_transaction_id=proof->>'original')
    or billing_candidate.valid_customer_period(nid,b,e) is distinct from true
    then return 'blocked'; end if;
  insert into billing_candidate.customer_renewal_probe(notice,starts,ends)
    values(nid,b,e) on conflict do nothing;
  if found then return 'recorded'; end if;
  if exists(select from billing_candidate.customer_renewal_probe where notice=nid and starts=b and ends=e)
    then return 'duplicate'; end if;
  return 'conflict';
end $$;

revoke all on function public.billing_accept_customer_period(jsonb), billing_candidate.accept_customer_period(jsonb)
  from public,anon,authenticated,service_role;
do $$
begin
 if (select md5(prosrc) from pg_proc where oid='billing_candidate.customer_sandbox(uuid,uuid,jsonb)'::regprocedure)
    is distinct from '62244828ac954beff4aa8db5c5a47efa' then raise exception 'restore mismatch'; end if;
end $$;
notify pgrst,'reload schema';
