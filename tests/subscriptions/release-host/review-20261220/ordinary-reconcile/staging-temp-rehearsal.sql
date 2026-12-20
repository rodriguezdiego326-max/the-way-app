begin;
create temp table studio_clock(now_ms bigint);
insert into studio_clock select floor(extract(epoch from statement_timestamp())*1000)::bigint;
create temp table staging_sandbox_membership_fixture(singleton bool,account_id uuid);
create temp table test_users(id uuid,raw_app_meta_data jsonb,deleted_at timestamptz,banned_until timestamptz);
create temp table test_sessions(id uuid,user_id uuid,not_after timestamptz);
create temp table customer_sandbox_receipts(transaction_id text primary key,original_id text,account_id uuid,product_id text,purchased_at timestamptz,expires_at timestamptz,signed_at timestamptz,invalidated bool);
create temp table notification_inbox(environment text,notification_id uuid,payload_hash text,signed_at timestamptz,notification_type text,kind text,original_transaction_id text,transaction_id text,state text,unique(environment,notification_id));
create temp table sandbox_retry_evidence(environment text,notification_id uuid,phase text);
create temp table feature_enforcement_config(singleton bool,enabled bool);
create temp table purchase_binding_config(singleton bool,enabled bool);
create temp table grace_config(singleton bool,enabled bool);
create temp table customer_sandbox_window(singleton bool,opens_at timestamptz,closes_at timestamptz);
create temp table checks(label text,passed bool);
insert into staging_sandbox_membership_fixture values(true,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
insert into test_users values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','{"solapath_fixture":"staging-family-expiry-v1"}',null,null);
insert into test_sessions values('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',null);
insert into feature_enforcement_config values(true,false);
insert into purchase_binding_config values(true,false);
insert into grace_config values(true,false);
insert into customer_sandbox_receipts
select tx,'100','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','com.rfgforge.solapath.family.monthly',to_timestamp((now_ms+ms)/1000.0),to_timestamp((now_ms+ms+1800000)/1000.0),to_timestamp((now_ms+ms+500)/1000.0),false
from studio_clock cross join (values('100',-6000000),('101',-4200000)) v(tx,ms);
insert into notification_inbox select 'Sandbox',('00000000-0000-0000-0000-'||lpad(tx,12,'0'))::uuid,repeat('a',64),to_timestamp((now_ms+ms-20000)/1000.0),'DID_RENEW','reconcile','100',tx,'queued'
from studio_clock cross join (values('100',-6000000),('101',-4200000),('102',-2400000),('103',-600000)) v(tx,ms);
CREATE OR REPLACE FUNCTION pg_temp.check_active_session(p_account uuid, p_session uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select exists(select 1 from pg_temp.test_sessions s join pg_temp.test_users u on u.id=s.user_id
 where s.id=p_session and s.user_id=p_account and (s.not_after is null or s.not_after>statement_timestamp())
 and (u.banned_until is null or u.banned_until<=statement_timestamp()) and u.deleted_at is null)
$function$;

CREATE OR REPLACE FUNCTION pg_temp.customer_sandbox(p_account uuid, p_session uuid, p_proof jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  moment timestamptz:=statement_timestamp();
  item pg_temp.customer_sandbox_receipts%rowtype;
  prior pg_temp.customer_sandbox_receipts%rowtype;
  latest pg_temp.customer_sandbox_receipts%rowtype;
  result text:='available';
  plan text:='free';
  can_buy boolean:=false;
  valid_until timestamptz;
begin
  if p_account is distinct from 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid or
     not exists(select from pg_temp.test_users u join pg_temp.staging_sandbox_membership_fixture f
       on f.account_id=u.id where f.singleton and u.id=p_account
       and u.raw_app_meta_data->>'solapath_fixture'='staging-family-expiry-v1')
     or pg_temp.check_active_session(p_account,p_session) is distinct from true
     or pg_temp.release_enabled() is distinct from false
     or (select enabled from pg_temp.purchase_binding_config where singleton) is distinct from false
     or (select enabled from pg_temp.feature_enforcement_config where singleton) is distinct from false
     or (select enabled from pg_temp.grace_config where singleton) is distinct from false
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
    perform pg_advisory_xact_lock(982145, 73);
    select * into prior from pg_temp.customer_sandbox_receipts where transaction_id=item.transaction_id;
    if found then
      if (prior.account_id,prior.original_id,prior.product_id,prior.purchased_at,prior.expires_at)
          is distinct from (item.account_id,item.original_id,item.product_id,item.purchased_at,item.expires_at)
      then return jsonb_build_object('status','conflict'); end if;
      if item.invalidated and not prior.invalidated then
        update pg_temp.customer_sandbox_receipts set invalidated=true,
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
          and not exists(select from pg_temp.customer_sandbox_window)
          and not exists(select from pg_temp.customer_sandbox_receipts r
            where (r.original_id=item.original_id and (r.account_id<>p_account or r.product_id<>item.product_id))
              or (r.account_id=p_account and r.expires_at>item.purchased_at and r.purchased_at<item.expires_at))
          and (select count(*)=1 and bool_and(r.original_id=item.original_id
              and r.product_id=item.product_id and not r.invalidated)
            from pg_temp.customer_sandbox_receipts r
            where r.account_id=p_account and r.expires_at=item.purchased_at)
          and (select count(*)=1 and bool_and(r.original_id=item.original_id
              and r.product_id=item.product_id and not r.invalidated and r.purchased_at=item.expires_at
              and r.expires_at=item.expires_at+interval '30 minutes')
            from pg_temp.customer_sandbox_receipts r
            where r.account_id=p_account and r.purchased_at>=item.expires_at)
          and (select count(*)=1 and bool_and(i.original_transaction_id=item.original_id
              and i.notification_type='DID_RENEW' and i.kind='reconcile' and d.notification_id is null
              and i.signed_at between item.purchased_at-interval '90 seconds' and item.purchased_at)
            from pg_temp.notification_inbox i
            left join pg_temp.sandbox_retry_evidence d using(environment,notification_id)
            where i.environment='Sandbox' and i.transaction_id=item.transaction_id)
          -- Null proof follows only the status path. A revoked or failed
          -- successor cannot qualify even if its paid end is in the future.
          and pg_temp.customer_sandbox(p_account,p_session,null)
            @> '{"status":"available","plan":"family","checkoutEnabled":false}'::jsonb
        ) is distinct from true then return jsonb_build_object('status','expired'); end if;
      end if;
      insert into pg_temp.customer_sandbox_receipts
        (transaction_id,original_id,account_id,product_id,purchased_at,expires_at,signed_at,invalidated)
        values(item.transaction_id,item.original_id,item.account_id,item.product_id,item.purchased_at,
          item.expires_at,item.signed_at,item.invalidated);
      result:='recorded';
    end if;
  end if;
  select * into latest from pg_temp.customer_sandbox_receipts
    where account_id=p_account order by purchased_at desc,signed_at desc,transaction_id desc limit 1;
  -- Never fall back to an older plan after expiry, upgrade or refund.
  if found and not latest.invalidated and latest.expires_at>moment
    and not exists(select from pg_temp.customer_sandbox_receipts r
      where r.account_id=p_account and r.purchased_at=latest.purchased_at and r.transaction_id<>latest.transaction_id)
    and not exists(select from pg_temp.notification_inbox i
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
  select exists(select from pg_temp.customer_sandbox_window
    where singleton and opens_at<=moment and closes_at>moment) into can_buy;
  return jsonb_build_object('status',result,'plan',plan,'checkoutEnabled',can_buy,
    'transactionId',item.transaction_id,'expiresAt',valid_until,'evaluatedAt',moment);
end $function$;

CREATE OR REPLACE FUNCTION pg_temp.release_enabled()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce((select enabled from pg_temp.purchase_binding_config where singleton),false)
$function$;

create function pg_temp.ordinary_reconcile_snapshot() returns jsonb language sql stable security invoker set search_path='' as $snapshot$
with fixture as (
 select f.account_id, u.raw_app_meta_data->>'solapath_fixture'='staging-family-expiry-v1' as marked
 from pg_temp.staging_sandbox_membership_fixture f
 join pg_temp.test_users u on u.id=f.account_id where f.singleton
), receipts as (
 select r.* from pg_temp.customer_sandbox_receipts r join fixture f using(account_id)
 where r.product_id='com.rfgforge.solapath.family.monthly'
), signals as (
 select i.*,d.phase from pg_temp.notification_inbox i
 left join pg_temp.sandbox_retry_evidence d using(environment,notification_id)
 where exists(select from receipts r where r.original_id=i.original_transaction_id
   or r.transaction_id=i.transaction_id)
   or exists(select from pg_temp.notification_inbox prior
      join receipts r on r.original_id=prior.original_transaction_id
      where prior.transaction_id=i.transaction_id)
), snapshot as (
 select jsonb_build_object(
 'project','axlfbhiedcrefyffmfvs',
 'checkedAt',floor(extract(epoch from statement_timestamp())*1000)::bigint,
 'fixtureCount',(select count(*) from pg_temp.staging_sandbox_membership_fixture where singleton),
 'fixtureMarked',(select marked from fixture),
 'account',(select account_id from fixture),
 'release',pg_temp.release_enabled(),
 'binding',(select enabled from pg_temp.purchase_binding_config where singleton),
 'enforcement',(select enabled from pg_temp.feature_enforcement_config where singleton),
 'grace',(select enabled from pg_temp.grace_config where singleton),
 'windows',(select count(*) from pg_temp.customer_sandbox_window),
 'crossAccountSeries',(select count(*) from pg_temp.customer_sandbox_receipts other
   where exists(select from receipts r where r.original_id=other.original_id
      and (r.account_id<>other.account_id or r.product_id<>other.product_id))),
 'receipts',coalesce((select jsonb_agg(jsonb_build_object(
   'transaction',transaction_id,'original',original_id,'account',account_id,'product',product_id,
   'purchase',floor(extract(epoch from purchased_at)*1000)::bigint,
   'expiry',floor(extract(epoch from expires_at)*1000)::bigint,
   'signed',floor(extract(epoch from signed_at)*1000)::bigint,'invalidated',invalidated
 ) order by purchased_at,transaction_id) from receipts),'[]'::jsonb),
 'notices',coalesce((select jsonb_agg(jsonb_build_object(
   'notification',notification_id,'transaction',transaction_id,'original',original_transaction_id,
   'environment',environment,'signed',floor(extract(epoch from signed_at)*1000)::bigint,
   'type',notification_type,'kind',kind,'phase',phase
 ) order by signed_at,notification_id) from signals),'[]'::jsonb)
 ) as data
)
select data from snapshot;
$snapshot$;
revoke all on function pg_temp.ordinary_reconcile_snapshot() from public,anon,authenticated,service_role;
-- REVIEW ONLY: trusted local/operator proposal + fresh snapshot rechecked atomically.
-- PostgreSQL cannot independently verify Apple JWS: never expose as a customer RPC.
-- Use solely with a directly verified live SDK proposal, not a log or user-supplied claim.
create function pg_temp.apply_ordinary_current_review(p jsonb,p_session uuid)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare a jsonb; exp jsonb:=p->'expected'; c jsonb:=p->'current'; account uuid; anchor jsonb;
 now_ms bigint:=floor(extract(epoch from statement_timestamp())*1000)::bigint;
 n integer; valid integer; applied jsonb; result jsonb;
begin
 if current_user<>'postgres' then raise exception 'operator_required'; end if;
 if not pg_try_advisory_xact_lock(982145,73) then raise exception 'reconcile_busy'; end if;
 -- LIVE_LOCKS
 lock table pg_temp.customer_sandbox_receipts in share row exclusive mode nowait;
 lock table pg_temp.notification_inbox,pg_temp.sandbox_retry_evidence,
    pg_temp.staging_sandbox_membership_fixture,pg_temp.purchase_binding_config,
    pg_temp.feature_enforcement_config,pg_temp.grace_config,
    pg_temp.customer_sandbox_window,pg_temp.test_users,pg_temp.test_sessions in share mode nowait;
 a:=pg_temp.ordinary_reconcile_snapshot();
 if (p->>'scope'='isolated_staging_sandbox' and jsonb_typeof(exp)='object'
    and a-'checkedAt'=exp-'checkedAt' and a->>'project'='axlfbhiedcrefyffmfvs'
    and a->'fixtureCount'='1'::jsonb and a->'fixtureMarked'='true'::jsonb
    and a->'release'='false'::jsonb and a->'binding'='false'::jsonb
    and a->'enforcement'='false'::jsonb and a->'grace'='false'::jsonb
    and a->'windows'='0'::jsonb and a->'crossAccountSeries'='0'::jsonb
    and jsonb_typeof(p->'chain')='array' and jsonb_typeof(c)='object'
    and (exp->>'checkedAt') ~ '^[0-9]{13}$' and p->'checkedAt'=exp->'checkedAt'
    and (exp->>'checkedAt')::bigint between now_ms-60000 and now_ms
    and (p->>'statusSigned') ~ '^[0-9]{13}$' and (p->>'statusSigned')::bigint between now_ms-60000 and now_ms+60000
    and p->>'statusTransactionDigest' ~ '^[a-f0-9]{64}$' and p->>'statusRenewalDigest' ~ '^[a-f0-9]{64}$') is not true
 then raise exception 'scope_or_snapshot_changed'; end if;
 account:=(a->>'account')::uuid;
 if pg_temp.check_active_session(account,p_session) is distinct from true then raise exception 'session_inactive'; end if;
 n:=jsonb_array_length(p->'chain');
 if n not between 1 and 12 or jsonb_array_length(a->'receipts') not between 2 and 1000
     or jsonb_array_length(a->'notices') not between 1 and 1000 then raise exception 'batch_shape'; end if;
 with r as (select * from jsonb_to_recordset(a->'receipts') as z(transaction text,original text,account uuid,product text,purchase bigint,expiry bigint,signed bigint,invalidated boolean)),
 last_r as (select * from r order by purchase desc limit 1),
 notices as (select * from jsonb_to_recordset(a->'notices') as z(notification uuid,transaction text,original text,environment text,signed bigint,type text,kind text,phase text)),
 chain as (select *,row_number() over(order by purchase) as seq from jsonb_to_recordset(p->'chain') as z(transaction text,notification uuid,purchase bigint,expiry bigint,signed bigint,digest text)),
 last_c as (select * from chain order by seq desc limit 1)
 select case when
  (select count(*) from chain)=n and (select count(distinct transaction) from chain)=n
  and (select count(distinct notification) from chain)=n and (select count(distinct purchase) from chain)=n
  and (select count(distinct digest) from chain)=n and (select count(distinct original) from r)=1
  and not exists(select from r where r.account is distinct from (a->>'account')::uuid or product is distinct from 'com.rfgforge.solapath.family.monthly' or invalidated is null or purchase>=expiry or purchase>now_ms or signed>now_ms+60000)
  and exists(select from last_r l where not l.invalidated and l.expiry<=now_ms and l.expiry-l.purchase=1800000
     and jsonb_build_object('transaction',l.transaction,'purchase',l.purchase,'expiry',l.expiry)=p->'anchor')
  and not exists(select from r x join r y on x.transaction<>y.transaction and x.purchase<y.expiry and x.expiry>y.purchase)
  and not exists(select from chain v cross join last_r l where (v.transaction ~ '^[1-9][0-9]{0,29}$' and v.notification is not null
     and v.purchase=l.expiry+(v.seq-1)*1800000 and v.expiry=v.purchase+1800000 and v.signed>=v.purchase
     and v.signed between now_ms-60000 and now_ms+60000 and v.digest ~ '^[a-f0-9]{64}$'
     and not exists(select from r where r.transaction=v.transaction)
     and (select count(*) from notices i where i.transaction=v.transaction)=1
     and exists(select from notices i where i.notification=v.notification and i.transaction=v.transaction and i.original=l.original
        and i.environment='Sandbox' and i.type='DID_RENEW' and i.kind='reconcile' and i.phase is null and i.signed between v.purchase-90000 and v.purchase)) is not true)
  and not exists(select from notices i cross join last_r l where i.environment is distinct from 'Sandbox' or i.original is distinct from l.original
    or (i.transaction=l.transaction and i.type in ('REFUND','REFUND_REVERSED','REVOKE','EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED'))
    or (i.signed>=l.purchase and i.transaction<>l.transaction and i.type in ('SUBSCRIBED','REFUND','REFUND_REVERSED','REVOKE','EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED'))
    or (i.signed>=l.expiry-90000 and i.type='DID_RENEW' and not exists(select from chain where chain.transaction=i.transaction)))
  and exists(select from last_r l cross join last_c v where v.purchase<=now_ms and v.expiry>now_ms
    and c->>'environment'='Sandbox' and c->>'bundleId'='com.rfgforge.solapath' and c->>'account'=a->>'account'
    and c->>'product'='com.rfgforge.solapath.family.monthly' and c->>'original'=l.original and c->>'transaction'=v.transaction
    and c->'invalidated'='false'::jsonb and floor(extract(epoch from (c->>'purchased')::timestamptz)*1000)::bigint=v.purchase
    and floor(extract(epoch from (c->>'expires')::timestamptz)*1000)::bigint=v.expiry
    and floor(extract(epoch from (c->>'signed')::timestamptz)*1000)::bigint between greatest(v.purchase,now_ms-60000) and now_ms+60000)
 then n else 0 end into valid;
 if valid<>n then raise exception 'proof_chain_mismatch'; end if;
 -- No historical receipt or basis change. Existing fixture-only writer independently
 -- requires active session, paused checkout and valid current receipt. Roll back
 -- if its postcondition fails. The notification/receipt locks prevent a race.
 if (pg_temp.customer_sandbox(account,p_session,null) @> '{"status":"available","plan":"free","checkoutEnabled":false}'::jsonb) is not true then raise exception 'not_free_baseline'; end if;
 applied:=pg_temp.customer_sandbox(account,p_session,c);
 result:=pg_temp.customer_sandbox(account,p_session,null);
 if (applied->>'status'='recorded' and result @> '{"status":"available","plan":"family","checkoutEnabled":false}'::jsonb
      and (result->>'expiresAt')::timestamptz=(c->>'expires')::timestamptz
      and (c->>'expires')::timestamptz>clock_timestamp()
      and floor(extract(epoch from clock_timestamp())*1000)::bigint-(exp->>'checkedAt')::bigint<=60000) is not true then raise exception 'write_postcondition_failed'; end if;
 return jsonb_build_object('status','recorded_current_only','expiresAt',result->'expiresAt');
end $fn$;
revoke all on function pg_temp.apply_ordinary_current_review(jsonb,uuid) from public,anon,authenticated,service_role;
create function pg_temp.proposal() returns jsonb language sql stable set search_path='' as $$
with s as(select pg_temp.ordinary_reconcile_snapshot() a), t as(select now_ms from pg_temp.studio_clock)
select jsonb_build_object('scope','isolated_staging_sandbox','expected',s.a,'checkedAt',s.a->'checkedAt',
 'anchor',jsonb_build_object('transaction','101','purchase',now_ms-4200000,'expiry',now_ms-2400000),
 'chain',jsonb_build_array(jsonb_build_object('transaction','102','notification','00000000-0000-0000-0000-000000000102','purchase',now_ms-2400000,'expiry',now_ms-600000,'signed',now_ms,'digest',repeat('1',64)),jsonb_build_object('transaction','103','notification','00000000-0000-0000-0000-000000000103','purchase',now_ms-600000,'expiry',now_ms+1200000,'signed',now_ms,'digest',repeat('2',64))),
 'current',jsonb_build_object('environment','Sandbox','bundleId','com.rfgforge.solapath','account','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','product','com.rfgforge.solapath.family.monthly','original','100','transaction','103','purchased',to_timestamp((now_ms-600000)/1000.0),'expires',to_timestamp((now_ms+1200000)/1000.0),'signed',to_timestamp(now_ms/1000.0),'invalidated',false),
 'statusTransactionDigest',repeat('3',64),'statusRenewalDigest',repeat('4',64),'statusSigned',now_ms) from s,t
$$;
create function pg_temp.reject(label text,p jsonb,session uuid default 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') returns void language plpgsql as $$
begin
 begin perform pg_temp.apply_ordinary_current_review(p,session);raise exception 'unexpected_accept';
 exception when others then insert into pg_temp.checks values(label,sqlerrm in ('scope_or_snapshot_changed','session_inactive','batch_shape','proof_chain_mismatch','not_free_baseline','write_postcondition_failed'));end;
end$$;
select pg_temp.reject('wrong session',pg_temp.proposal(),'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbc');
select pg_temp.reject('scope',jsonb_set(pg_temp.proposal(),'{scope}','"production"'));
select pg_temp.reject('expected altered',jsonb_set(pg_temp.proposal(),'{expected,windows}','1'));
select pg_temp.reject('stale status',jsonb_set(pg_temp.proposal(),'{statusSigned}',to_jsonb((select now_ms-61000 from studio_clock))));
select pg_temp.reject('bad status digest',jsonb_set(pg_temp.proposal(),'{statusTransactionDigest}','"wrong"'));
select pg_temp.reject('duplicate transaction',jsonb_set(pg_temp.proposal(),'{chain,1,transaction}','"102"'));
select pg_temp.reject('wrong notification',jsonb_set(pg_temp.proposal(),'{chain,1,notification}','"00000000-0000-0000-0000-000000000104"'));
select pg_temp.reject('missing first successor',jsonb_set(pg_temp.proposal(),'{chain}',jsonb_build_array(pg_temp.proposal()->'chain'->1)));
select pg_temp.reject('bad proof digest',jsonb_set(pg_temp.proposal(),'{chain,0,digest}','"wrong"'));
select pg_temp.reject('duplicate proof digest',jsonb_set(pg_temp.proposal(),'{chain,1,digest}',pg_temp.proposal()->'chain'->0->'digest'));
select pg_temp.reject('wrong original',jsonb_set(pg_temp.proposal(),'{current,original}','"999"'));
select pg_temp.reject('wrong account',jsonb_set(pg_temp.proposal(),'{current,account}','"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab"'));
select pg_temp.reject('production payload',jsonb_set(pg_temp.proposal(),'{current,environment}','"Production"'));
select pg_temp.reject('revoked',jsonb_set(pg_temp.proposal(),'{current,invalidated}','true'));
select pg_temp.reject('not current transaction',jsonb_set(pg_temp.proposal(),'{current,transaction}','"102"'));
select pg_temp.reject('wrong expiry',jsonb_set(pg_temp.proposal(),'{current,expires}','"2027-01-01T00:00:00Z"'));
update pg_temp.test_sessions set not_after=clock_timestamp()-interval '1s';
select pg_temp.reject('elapsed session',pg_temp.proposal());
update pg_temp.test_sessions set not_after=null;
update pg_temp.feature_enforcement_config set enabled=true;
select pg_temp.reject('enforcement enabled',pg_temp.proposal());
update pg_temp.feature_enforcement_config set enabled=false;
update pg_temp.test_users set banned_until=clock_timestamp()+interval '1 hour';
select pg_temp.reject('banned account',pg_temp.proposal());
update pg_temp.test_users set banned_until=null;
insert into pg_temp.notification_inbox select 'Sandbox','00000000-0000-0000-0000-000000000105',repeat('c',64),clock_timestamp(),'REFUND','reconcile','100','103','queued';
select pg_temp.reject('refund after signed read',pg_temp.proposal());
delete from pg_temp.notification_inbox where notification_id='00000000-0000-0000-0000-000000000105';
insert into pg_temp.checks select 'before valid no new receipt',count(*)=2 from pg_temp.customer_sandbox_receipts;
insert into pg_temp.checks select 'baseline Free',pg_temp.customer_sandbox('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',null) @> '{"status":"available","plan":"free","checkoutEnabled":false}';
create temp table original_proposal(p jsonb);
insert into original_proposal select pg_temp.proposal();
insert into pg_temp.checks select 'current only applied',pg_temp.apply_ordinary_current_review(p,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')->>'status'='recorded_current_only' from original_proposal;
insert into pg_temp.checks select 'exactly one new receipt, no expired gap inserted',count(*)=3 and count(*) filter(where transaction_id='103')=1 and count(*) filter(where transaction_id='102')=0 from pg_temp.customer_sandbox_receipts;
insert into pg_temp.checks select 'Family current checkout paused',pg_temp.customer_sandbox('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',null) @> '{"status":"available","plan":"family","checkoutEnabled":false}';
select pg_temp.reject('stale replay after write',p) from original_proposal;
insert into pg_temp.checks select 'no duplicate receipt',count(*)=3 from pg_temp.customer_sandbox_receipts;
select count(*) total,count(*) filter(where passed) passed,coalesce(jsonb_agg(label) filter(where passed is not true),'[]'::jsonb) failed from pg_temp.checks;
rollback;
