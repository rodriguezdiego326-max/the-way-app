-- REVIEW ONLY; no authorization to run or commit against hosted tables.
begin;
-- Review-only, Staging V2; verified proof evidence, not an entitlement source.
create table billing_candidate.sandbox_ordinary_renewal_proofs(
 notification_id uuid primary key,
 transaction_id text not null unique check(transaction_id ~ '^[0-9]{1,30}$'),
 original_id text not null check(original_id ~ '^[0-9]{1,30}$'),
 account_id uuid not null,
 purchase_at timestamptz not null,
 expires_at timestamptz not null check(expires_at-purchase_at=interval '30 minutes'),
 tx_signed_at timestamptz not null,
 tx_hash text not null unique check(tx_hash ~ '^[a-f0-9]{64}$'),
 archived_at timestamptz not null default statement_timestamp(),
 unique(original_id,purchase_at)
);
alter table billing_candidate.sandbox_ordinary_renewal_proofs enable row level security;
revoke all on billing_candidate.sandbox_ordinary_renewal_proofs from public,anon,authenticated,service_role;
create function billing_candidate.record_sandbox_ordinary_proof(
 p_id uuid,p_hash text,p_signed timestamptz,p_type text,p_kind text,p_original text,p_transaction text,
 p_account uuid,p_purchase timestamptz,p_expires timestamptz,p_tx_signed timestamptz,p_tx_hash text)
returns text language plpgsql security definer set search_path='' as $fn$
declare outcome text; now_at timestamptz:=clock_timestamp();
begin
 if billing_candidate.release_enabled() is distinct from false then return 'unknown'; end if;
 if not pg_try_advisory_xact_lock(732604,1701) then return 'unknown'; end if;
 -- Preserve the existing verified event even when its ordinary proof cannot be retained.
 outcome:=billing_candidate.record_notification('Sandbox',p_id,p_hash,p_signed,p_type,p_kind,p_original,p_transaction);
 if outcome is null or outcome not in ('stored','already_stored') then return outcome; end if;
 if (p_type='DID_RENEW' and p_kind='reconcile' and p_account is not null
  and p_tx_hash ~ '^[a-f0-9]{64}$' and p_purchase is not null and p_expires is not null and p_tx_signed is not null
  and isfinite(p_purchase) and isfinite(p_expires) and isfinite(p_tx_signed) and isfinite(p_signed)
  and p_purchase<=now_at+interval '90 seconds' and p_expires>now_at
  and p_expires-p_purchase=interval '30 minutes'
  and p_tx_signed<=now_at+interval '60 seconds'
  and p_tx_signed between p_purchase-interval '90 seconds' and p_purchase+interval '90 seconds'
  and p_signed between p_purchase-interval '90 seconds' and p_purchase+interval '90 seconds'
  and p_tx_signed between p_signed-interval '90 seconds' and p_signed+interval '90 seconds'
  and billing_candidate.release_enabled() is false
  and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
  and (select enabled from billing_candidate.purchase_binding_config where singleton) is false
  and (select enabled from billing_candidate.grace_config where singleton) is false
  and not exists(select from billing_candidate.customer_sandbox_window)) is not true then return outcome; end if;
 -- SCOPE_MARKER
 if (select count(*) from billing_candidate.staging_sandbox_membership_fixture where singleton)<>1
   or not exists(select from billing_candidate.staging_sandbox_membership_fixture f join auth.users u on u.id=f.account_id
        where f.singleton and f.account_id=p_account and u.raw_app_meta_data->>'solapath_fixture'='staging-family-expiry-v1'
          and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now_at))
   or not exists(select from billing_candidate.customer_sandbox_receipts r where r.original_id=p_original and
        r.account_id=p_account and r.product_id='com.rfgforge.solapath.family.monthly')
   or exists(select from billing_candidate.customer_sandbox_receipts r where r.original_id=p_original and
        (r.account_id<>p_account or r.product_id<>'com.rfgforge.solapath.family.monthly'))
   or exists(select from billing_candidate.customer_sandbox_receipts r where r.transaction_id=p_transaction
       and (r.original_id<>p_original or r.account_id<>p_account or r.product_id<>'com.rfgforge.solapath.family.monthly'))
   or exists(select from billing_candidate.customer_sandbox_receipts r where r.original_id=p_original and
       ((r.transaction_id=p_transaction and (r.purchased_at<>p_purchase or r.expires_at<>p_expires or r.invalidated))
        or (r.transaction_id<>p_transaction and r.purchased_at<p_expires and r.expires_at>p_purchase)))
   or exists(select from billing_candidate.notification_inbox i where i.environment='Sandbox' and i.original_transaction_id=p_original
       and i.transaction_id=p_transaction and i.notification_id<>p_id and i.notification_type in ('DID_RENEW','SUBSCRIBED','REFUND','REFUND_REVERSED','REVOKE','EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED'))
 then return outcome; end if;
 -- A previously verified and currently uninvalidated exact predecessor is required.
 -- Do not claim a gap across retry, refund, expiration or new purchase.
 if not exists(select from billing_candidate.customer_sandbox_receipts r where
   r.original_id=p_original and r.account_id=p_account and r.product_id='com.rfgforge.solapath.family.monthly'
   and r.transaction_id<>p_transaction and not r.invalidated and r.expires_at=p_purchase
   and not exists(select from billing_candidate.notification_inbox i where i.environment='Sandbox'
      and i.original_transaction_id=p_original and i.transaction_id=r.transaction_id and i.notification_type in
      ('REFUND','REFUND_REVERSED','REVOKE','EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED')))
 then return outcome; end if;
 insert into billing_candidate.sandbox_ordinary_renewal_proofs(notification_id,transaction_id,original_id,account_id,purchase_at,expires_at,tx_signed_at,tx_hash)
 values(p_id,p_transaction,p_original,p_account,p_purchase,p_expires,p_tx_signed,p_tx_hash) on conflict do nothing;
 if not exists(select from billing_candidate.sandbox_ordinary_renewal_proofs a where
  (a.notification_id,a.transaction_id,a.original_id,a.account_id,a.purchase_at,a.expires_at,a.tx_signed_at,a.tx_hash)
  is not distinct from (p_id,p_transaction,p_original,p_account,p_purchase,p_expires,p_tx_signed,p_tx_hash))
 then raise exception 'Conflicting ordinary renewal proof'; end if;
 return outcome;
end
$fn$;
revoke all on function billing_candidate.record_sandbox_ordinary_proof(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz,text)
 from public,anon,authenticated,service_role;
grant execute on function billing_candidate.record_sandbox_ordinary_proof(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz,text) to service_role;
create function public.billing_record_sandbox_ordinary_proof(p_id uuid,p_hash text,p_signed timestamptz,p_type text,p_kind text,p_original text,p_transaction text,
 p_account uuid,p_purchase timestamptz,p_expires timestamptz,p_tx_signed timestamptz,p_tx_hash text)
returns text language sql security invoker set search_path='' as $$
 select billing_candidate.record_sandbox_ordinary_proof(p_id,p_hash,p_signed,p_type,p_kind,p_original,p_transaction,
    p_account,p_purchase,p_expires,p_tx_signed,p_tx_hash);
$$;
revoke all on function public.billing_record_sandbox_ordinary_proof(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz,text)
 from public,anon,authenticated,service_role;
grant execute on function public.billing_record_sandbox_ordinary_proof(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz,text) to service_role;
rollback;
