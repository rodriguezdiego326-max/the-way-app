begin;
-- Staging V2 only. This temporary, two-period qualification never writes
-- a device receipt. Only the private synthetic plan can use the observation.
do $$
begin
  if (select md5(prosrc) from pg_proc where oid='billing_candidate.customer_sandbox(uuid,uuid,jsonb)'::regprocedure)
     is distinct from '62244828ac954beff4aa8db5c5a47efa'
    or (select md5(prosrc) from pg_proc where oid='billing_candidate.accept_customer_period(jsonb)'::regprocedure)
     is distinct from '6e0b598a713473975d0fce04da6900a4'
    or (select md5(prosrc) from pg_proc where oid='billing_candidate.valid_customer_period(uuid,timestamptz,timestamptz)'::regprocedure)
     is distinct from '11bd5ffad197e01320636c20c0bb6fda'
    or billing_candidate.release_enabled() is distinct from false
    or exists(select from billing_candidate.customer_sandbox_window)
    or not exists(select from billing_candidate.customer_sandbox_receipts where
        account_id='38bd8279-0a13-462b-9563-45d5c830ea5d' and product_id='com.rfgforge.solapath.family.monthly'
        and expires_at=timestamptz '2026-12-18 05:59:51+00' and not invalidated)
    then raise exception 'unexpected host, code or receipt state'; end if;
end $$;

create table billing_candidate.customer_family_chain (
  notice uuid not null unique,
  starts timestamptz primary key check(starts in ('2026-12-18 05:59:51+00','2026-12-18 06:29:51+00')),
  ends timestamptz not null check(ends=starts+interval '30 minutes'),
  recorded_at timestamptz not null default statement_timestamp()
);
alter table billing_candidate.customer_family_chain enable row level security;
revoke all on billing_candidate.customer_family_chain from public,anon,authenticated,service_role;

-- Each observed period needs its own independently verified nested proof and
-- matching inbox record. The second period also requires a contiguous first
-- period, still backed by either the preceding receipt or its own phone match.
create function billing_candidate.valid_family_chain(nid uuid,b timestamptz,e timestamptz)
returns boolean language sql stable security invoker set search_path='' as $$
  select case
    when e is distinct from b+interval '30 minutes' then false
    when b=timestamptz '2026-12-18 05:59:51+00' then billing_candidate.valid_customer_period(nid,b,e)
    when b=timestamptz '2026-12-18 06:29:51+00' then exists(
      select from billing_candidate.customer_family_chain p
      join billing_candidate.notification_inbox a on a.environment='Sandbox' and a.notification_id=p.notice
      join billing_candidate.notification_inbox i on i.environment='Sandbox' and i.notification_id=nid
        and i.original_transaction_id=a.original_transaction_id and i.transaction_id<>a.transaction_id
      where p.ends=b and a.kind='reconcile' and a.notification_type='DID_RENEW'
        and a.signed_at>=p.starts-interval '60 seconds' and a.signed_at<p.ends
        and i.kind='reconcile' and i.notification_type='DID_RENEW' and i.transaction_id<>i.original_transaction_id
        and i.signed_at>=b-interval '60 seconds' and i.signed_at<e
        and i.received_at>=b-interval '60 seconds' and i.received_at<e
        and not exists(select from billing_candidate.customer_sandbox_receipts r where r.transaction_id=i.transaction_id)
        and not exists(select from billing_candidate.notification_inbox h
          where h.environment='Sandbox' and h.original_transaction_id=i.original_transaction_id
            and h.notification_id not in (a.notification_id,i.notification_id)
            and h.notification_type in ('DID_RENEW','SUBSCRIBED','DID_CHANGE_RENEWAL_PREF','OFFER_REDEEMED')
            and h.signed_at>=p.starts-interval '60 seconds' and h.signed_at<e-interval '60 seconds')
        and (billing_candidate.valid_customer_period(p.notice,p.starts,p.ends)
          or (exists(select from billing_candidate.customer_sandbox_receipts r
               where r.transaction_id=a.transaction_id and r.original_id=a.original_transaction_id
                 and r.purchased_at=p.starts and r.expires_at=p.ends and not r.invalidated
                 and r.product_id='com.rfgforge.solapath.family.monthly'
                 and r.account_id='38bd8279-0a13-462b-9563-45d5c830ea5d')
            and billing_candidate.valid_customer_period(nid,b,e))))
    else false end
$$;
revoke all on function billing_candidate.valid_family_chain(uuid,timestamptz,timestamptz)
  from public,anon,authenticated,service_role;

create or replace function billing_candidate.accept_customer_period(proof jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare
  b timestamptz:=(proof->>'starts')::timestamptz;
  e timestamptz:=(proof->>'ends')::timestamptz;
  nid uuid:=(proof->>'notice')::uuid;
begin
  perform pg_advisory_xact_lock(732604,1701);
  if b is null or b not in (timestamptz '2026-12-18 05:59:51+00',timestamptz '2026-12-18 06:29:51+00')
    or statement_timestamp()<b-interval '60 seconds' or statement_timestamp()>=b+interval '2 minutes'
    or e is null or e<=statement_timestamp()
    or proof->>'environment' is distinct from 'Sandbox'
    or proof->>'account' is distinct from '38bd8279-0a13-462b-9563-45d5c830ea5d'
    or proof->>'product' is distinct from 'com.rfgforge.solapath.family.monthly'
    or not exists(select from billing_candidate.notification_inbox i
      where i.environment='Sandbox' and i.notification_id=nid and i.payload_hash=proof->>'hash'
        and i.signed_at=(proof->>'signed')::timestamptz and i.transaction_id=proof->>'transaction'
        and i.original_transaction_id=proof->>'original')
    or billing_candidate.valid_family_chain(nid,b,e) is distinct from true
    then return 'blocked'; end if;
  insert into billing_candidate.customer_family_chain(notice,starts,ends)
    values(nid,b,e) on conflict do nothing;
  if found then return 'recorded'; end if;
  if exists(select from billing_candidate.customer_family_chain where notice=nid and starts=b and ends=e)
    then return 'duplicate'; end if;
  return 'conflict';
end $$;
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
    select x.ends into valid_until from billing_candidate.customer_family_chain x
      where latest.expires_at<=x.starts and x.starts<=moment and moment<x.ends
        and billing_candidate.valid_family_chain(x.notice,x.starts,x.ends);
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
  b timestamptz:='2026-12-18 05:59:51+00';
  e timestamptz:=b+interval '30 minutes';
  proof jsonb; p2 jsonb; t2 text:='999999999999999999999999999362';
  n2 uuid:='ff000000-0000-4000-8000-000000000362';
  e2 timestamptz:=e+interval '30 minutes'; r jsonb; k text;
begin
  foreach fn in array array['billing_candidate.customer_sandbox(uuid,uuid,jsonb)'::regprocedure,
    'billing_candidate.accept_customer_period(jsonb)'::regprocedure] loop
    execute replace(pg_get_functiondef(fn),'statement_timestamp()', 'pg_catalog.current_setting(''test.family_clock'')::timestamptz');
  end loop;
  select a.account_id,s.id,a.original_id into strict acct,sess,orig from billing_candidate.customer_sandbox_receipts a
    join auth.sessions s on s.user_id=a.account_id where a.expires_at=b
    and billing_candidate.check_active_session(a.account_id,s.id) is true order by s.created_at desc limit 1;
  if has_table_privilege('service_role','billing_candidate.customer_family_chain','SELECT')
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
  p2:=proof||jsonb_build_object('transaction',t2,'notice',n2,'signed',e-interval '51 seconds','starts',e,'ends',e2);
  insert into billing_candidate.notification_inbox(environment,notification_id,payload_hash,signed_at,notification_type,kind,
    original_transaction_id,transaction_id,received_at,state)
    values('Sandbox',n2,repeat('a',64),e-interval '51 seconds','DID_RENEW','reconcile',orig,t2,e-interval '50 seconds','queued');
  perform set_config('test.family_clock',(e-interval '45 seconds')::text,true);
  if public.billing_accept_customer_period(p2)<>'blocked' then raise exception 'missing first notice proof'; end if;
  perform set_config('test.family_clock',(b-interval '45 seconds')::text,true);
  if public.billing_accept_customer_period(proof)<>'recorded' then raise exception 'not recorded'; end if;
  if public.billing_accept_customer_period(proof)<>'duplicate' then raise exception 'replay'; end if;
  if public.billing_accept_customer_period(proof||jsonb_build_object('ends',e-interval '1 second'))<>'blocked'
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
  perform set_config('test.family_clock',(e-interval '45 seconds')::text,true);
  if public.billing_accept_customer_period(p2)<>'recorded' then raise exception 'second approval'; end if;
  if public.billing_accept_customer_period(p2)<>'duplicate' then raise exception 'second replay'; end if;
  if (public.billing_customer_sandbox(acct,sess,null)->>'expiresAt')::timestamptz is distinct from e
    then raise exception 'second early'; end if;
  perform set_config('test.family_clock',e::text,true);
  r:=public.billing_customer_sandbox(acct,sess,null);
  if (r->>'expiresAt')::timestamptz is distinct from e2 or r->>'plan' is distinct from 'family'
    or r->>'checkoutEnabled' is distinct from 'false' then raise exception 'second boundary'; end if;
  perform set_config('test.family_clock',e2::text,true);
  if public.billing_customer_sandbox(acct,sess,null)->>'plan' is distinct from 'free' then raise exception 'second expiry'; end if;
  perform set_config('test.family_clock',(e+interval '5 seconds')::text,true);
  foreach k in array array['REFUND','EXPIRED','REVOKE','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED'] loop
    begin
      insert into billing_candidate.notification_inbox(environment,notification_id,payload_hash,signed_at,notification_type,kind,
        original_transaction_id,transaction_id,received_at,state)
        values('Sandbox',gen_random_uuid(),repeat('b',64),b,k,'reconcile',orig,tid,b,'queued');
      if public.billing_customer_sandbox(acct,sess,null)->>'plan' is distinct from 'free' then raise exception 'terminal %',k; end if;
      raise exception sqlstate 'Z0001';
    exception when sqlstate 'Z0001' then null; end;
  end loop;
  proof:=p2; tid:=t2; b:=e; e:=e2;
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
