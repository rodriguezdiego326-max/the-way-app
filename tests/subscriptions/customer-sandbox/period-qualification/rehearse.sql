begin;
-- Staging V2 only. This temporary, single-period qualification never writes
-- a device receipt. Only the private synthetic plan can use the observation.
do $$
begin
  if (select md5(prosrc) from pg_proc where oid='billing_candidate.customer_sandbox(uuid,uuid,jsonb)'::regprocedure)
     is distinct from '62244828ac954beff4aa8db5c5a47efa'
    or billing_candidate.release_enabled() is distinct from false
    or exists(select from billing_candidate.customer_sandbox_window)
    or not exists(select from billing_candidate.customer_sandbox_receipts where
        account_id='38bd8279-0a13-462b-9563-45d5c830ea5d' and product_id='com.rfgforge.solapath.family.monthly'
        and expires_at=timestamptz '2026-12-18 05:29:51+00' and not invalidated)
    then raise exception 'unexpected host, code or receipt state'; end if;
end $$;

create table billing_candidate.customer_renewal_probe (
  singleton boolean primary key default true check(singleton),
  notice uuid not null,
  starts timestamptz not null check(starts=timestamptz '2026-12-18 05:29:51+00'),
  ends timestamptz not null check(ends>starts and ends<=starts+interval '30 minutes'),
  recorded_at timestamptz not null default statement_timestamp()
);
alter table billing_candidate.customer_renewal_probe enable row level security;
revoke all on billing_candidate.customer_renewal_probe from public,anon,authenticated,service_role;

-- Called at admission and again on every status read. No caller-supplied
-- owner or lineage can establish the original purchase.
create function billing_candidate.valid_customer_period(nid uuid,b timestamptz,e timestamptz)
returns boolean language sql stable security invoker set search_path='' as $$
  select count(*)=1 from billing_candidate.notification_inbox i
  join billing_candidate.customer_sandbox_receipts prev on prev.original_id=i.original_transaction_id
   and prev.expires_at=b and not prev.invalidated and prev.recorded_at<=i.received_at
  join billing_candidate.customer_sandbox_receipts initial on initial.transaction_id=prev.original_id
   and initial.original_id=prev.original_id and initial.account_id=prev.account_id
   and initial.product_id=prev.product_id and not initial.invalidated
  join billing_candidate.staging_sandbox_membership_fixture f on f.singleton and f.account_id=prev.account_id
  join auth.users u on u.id=f.account_id and u.raw_app_meta_data->>'solapath_fixture'='staging-family-expiry-v1'
  where i.environment='Sandbox' and i.notification_id=nid and i.notification_type='DID_RENEW'
    and i.kind='reconcile' and i.transaction_id<>i.original_transaction_id
    and i.signed_at>=b-interval '60 seconds' and i.signed_at<e
    and i.received_at>=b-interval '60 seconds' and i.received_at<e
    and e>b and e<=b+interval '30 minutes'
    and prev.account_id='38bd8279-0a13-462b-9563-45d5c830ea5d'::uuid
    and prev.product_id='com.rfgforge.solapath.family.monthly'
    and initial.purchased_at=timestamptz '2026-12-18 01:19:51+00'
    and billing_candidate.release_enabled() is false
    and (select enabled from billing_candidate.purchase_binding_config where singleton) is false
    and (select enabled from billing_candidate.feature_enforcement_config where singleton) is false
    and (select enabled from billing_candidate.grace_config where singleton) is false
    and not exists(select from billing_candidate.customer_sandbox_window)
    and not exists(select from billing_candidate.customer_sandbox_receipts r
      where (r.account_id=prev.account_id or r.original_id=prev.original_id or r.transaction_id=i.transaction_id)
        and (r.account_id<>prev.account_id or r.original_id<>prev.original_id or r.product_id<>prev.product_id
          or r.invalidated or r.expires_at>b or r.transaction_id=i.transaction_id))
    and not exists(select from billing_candidate.notification_inbox h
      where h.environment='Sandbox' and h.original_transaction_id=prev.original_id
        and (h.notification_type in ('EXPIRED','REVOKE','REFUND','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED')
          or (h.notification_id<>nid and h.signed_at>=b-interval '60 seconds'
             and h.notification_type in ('SUBSCRIBED','DID_CHANGE_RENEWAL_PREF','OFFER_REDEEMED'))
          or (h.notification_id<>nid and h.notification_type='DID_RENEW'
             and h.signed_at>=b-interval '60 seconds' and h.signed_at<e-interval '60 seconds')))
$$;
revoke all on function billing_candidate.valid_customer_period(uuid,timestamptz,timestamptz)
  from public,anon,authenticated,service_role;

create function billing_candidate.accept_customer_period(proof jsonb)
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
create function public.billing_accept_customer_period(proof jsonb)
returns text language sql security invoker set search_path='' as $$
  select billing_candidate.accept_customer_period(proof)
$$;
revoke all on function public.billing_accept_customer_period(jsonb),
 billing_candidate.accept_customer_period(jsonb) from public,anon,authenticated;
grant execute on function public.billing_accept_customer_period(jsonb),
 billing_candidate.accept_customer_period(jsonb) to service_role;

-- Keep all existing session checks and all device receipt validation intact.
do $patch$
declare
 src text:=pg_get_functiondef('billing_candidate.customer_sandbox(uuid,uuid,jsonb)'::regprocedure);
 marker text:='  select exists(select from billing_candidate.customer_sandbox_window';
 addition text:=$block$  if plan='free' and latest.account_id=p_account and latest.expires_at<=moment
    and latest.product_id='com.rfgforge.solapath.family.monthly' and not latest.invalidated then
    select x.ends into valid_until from billing_candidate.customer_renewal_probe x
      where x.starts=latest.expires_at and x.starts<=moment and moment<x.ends
        and billing_candidate.valid_customer_period(x.notice,x.starts,x.ends);
    if found then plan:='family'; end if;
  end if;
$block$;
begin
 if array_length(string_to_array(src,marker),1)<>2 then raise exception 'unexpected source'; end if;
 execute replace(src,marker,addition||marker);
end $patch$;
notify pgrst,'reload schema';
-- Rehearsal only. Run after installing the probe in the SAME rollback-only transaction.
-- Replace clock reads only on uncommitted function versions. Do not commit.
do $test$
declare
  fn regprocedure;
  acct uuid;
  sess uuid;
  nid uuid:='ff000000-0000-4000-8000-000000000361';
  tid text:='999999999999999999999999999361';
  orig text;
  b timestamptz:='2026-12-18 05:29:51+00';
  e timestamptz:=b+interval '30 minutes';
  proof jsonb; r jsonb; k text;
begin
  foreach fn in array array['billing_candidate.customer_sandbox(uuid,uuid,jsonb)'::regprocedure,
    'billing_candidate.accept_customer_period(jsonb)'::regprocedure] loop
    execute replace(pg_get_functiondef(fn),'statement_timestamp()', 'pg_catalog.current_setting(''test.family_clock'')::timestamptz');
  end loop;
  select a.account_id,s.id,a.original_id into strict acct,sess,orig from billing_candidate.customer_sandbox_receipts a
    join auth.sessions s on s.user_id=a.account_id where a.expires_at=b
    and billing_candidate.check_active_session(a.account_id,s.id) is true order by s.created_at desc limit 1;
  if has_table_privilege('service_role','billing_candidate.customer_renewal_probe','SELECT')
    or has_function_privilege('anon','public.billing_accept_customer_period(jsonb)','EXECUTE')
    or has_function_privilege('authenticated','public.billing_accept_customer_period(jsonb)','EXECUTE')
    or has_function_privilege('authenticated','billing_candidate.accept_customer_period(jsonb)','EXECUTE')
    or not has_function_privilege('service_role','public.billing_accept_customer_period(jsonb)','EXECUTE')
    then raise exception 'ACL'; end if;
  perform set_config('test.family_clock',(b-interval '45 seconds')::text,true);
  proof:=jsonb_build_object('notice',nid,'starts',b,'ends',e,'signed',b-interval '51 seconds',
    'hash',repeat('a',64),'transaction',tid,'original',orig,'account',acct,'environment','Sandbox',
    'product','com.rfgforge.solapath.family.monthly');
  if public.billing_accept_customer_period(proof)<>'blocked' then raise exception 'missing inbox'; end if;
  insert into billing_candidate.notification_inbox(environment,notification_id,payload_hash,signed_at,notification_type,kind,
    original_transaction_id,transaction_id,received_at,state)
    values('Sandbox',nid,repeat('a',64),b-interval '51 seconds','DID_RENEW','reconcile',orig,tid,b-interval '50 seconds','queued');
  foreach k in array array['environment','account','hash','signed','product','transaction','original','notice','starts','ends'] loop
    if public.billing_accept_customer_period(proof-k)<>'blocked' then raise exception 'missing field %',k; end if;
  end loop;
  if public.billing_accept_customer_period(proof||jsonb_build_object('ends',e+interval '1 second'))<>'blocked'
    then raise exception 'overlong period'; end if;
  if public.billing_accept_customer_period(proof)<>'recorded' then raise exception 'not recorded'; end if;
  if public.billing_accept_customer_period(proof)<>'duplicate' then raise exception 'replay'; end if;
  if public.billing_accept_customer_period(proof||jsonb_build_object('ends',e-interval '1 second'))<>'conflict'
    then raise exception 'conflict'; end if;
  if (public.billing_customer_sandbox(acct,sess,null)->>'expiresAt')::timestamptz is distinct from b
    then raise exception 'early'; end if;
  perform set_config('test.family_clock',b::text,true);
  r:=public.billing_customer_sandbox(acct,sess,null);
  if (r->>'expiresAt')::timestamptz is distinct from e or r->>'plan' is distinct from 'family'
    or r->>'checkoutEnabled' is distinct from 'false' then raise exception 'boundary'; end if;
  if public.billing_customer_sandbox(acct,nid,null)->>'status' is distinct from 'denied'
    or public.billing_customer_sandbox(nid,sess,null)->>'status' is distinct from 'denied'
    then raise exception 'principal'; end if;
  perform set_config('test.family_clock',e::text,true);
  if public.billing_customer_sandbox(acct,sess,null)->>'plan' is distinct from 'free' then raise exception 'expired'; end if;
  perform set_config('test.family_clock',(b+interval '5 seconds')::text,true);
  foreach k in array array['REFUND','EXPIRED','REVOKE','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED'] loop
    begin
      insert into billing_candidate.notification_inbox(environment,notification_id,payload_hash,signed_at,notification_type,kind,
        original_transaction_id,transaction_id,received_at,state)
        values('Sandbox',gen_random_uuid(),repeat('b',64),b,k,'reconcile',orig,tid,b,'queued');
      if public.billing_customer_sandbox(acct,sess,null)->>'plan' is distinct from 'free' then raise exception 'terminal %',k; end if;
      raise exception sqlstate 'Z0001';
    exception when sqlstate 'Z0001' then null; end;
  end loop;
  proof:=proof||jsonb_build_object('purchased',b,'expires',e,'bundleId','com.rfgforge.solapath','invalidated',false,'signed',b+interval '1 second');
  r:=public.billing_customer_sandbox(acct,sess,proof);
  if r->>'status' is distinct from 'recorded' or r->>'plan' is distinct from 'family' then raise exception 'catchup'; end if;
  r:=public.billing_customer_sandbox(acct,sess,proof);
  if r->>'status' is distinct from 'already_recorded' or (select count(*) from billing_candidate.customer_sandbox_receipts where transaction_id=tid)<>1
    then raise exception 'device duplicate'; end if;
  r:=public.billing_customer_sandbox(acct,sess,proof||jsonb_build_object('invalidated',true));
  if r->>'plan' is distinct from 'free' then raise exception 'revived'; end if;
end $test$;
select 'passed' as rehearsal;
rollback;
