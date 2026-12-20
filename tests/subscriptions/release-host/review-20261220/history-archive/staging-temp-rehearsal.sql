begin;
create temp table archive_fixture(snapshot jsonb not null, proofs jsonb not null);
create function pg_temp.snapshot() returns jsonb language sql stable set search_path='' as $$select snapshot from pg_temp.archive_fixture$$;
-- Review-only core. Not an Apple verifier; accepts ONLY a trusted, post-verification operator batch.
create temporary table pg_temp.verified_periods(
  transaction_id text primary key check(transaction_id ~ '^[1-9][0-9]{0,29}$'),
  original_id text not null check(original_id ~ '^[1-9][0-9]{0,29}$'),
  account_id uuid not null,
  notification_id uuid not null unique,
  product_id text not null check(product_id='com.rfgforge.solapath.family.monthly'),
  purchase_ms bigint not null,
  expiry_ms bigint not null check(expiry_ms-purchase_ms=1800000),
  signed_ms bigint not null check(signed_ms>=purchase_ms),
  proof_sha256 text not null unique check(proof_sha256 ~ '^[0-9a-f]{64}$'),
  archived_at timestamptz not null default statement_timestamp(),
  unique(original_id,purchase_ms)
);
alter table pg_temp.verified_periods enable row level security;
revoke all on pg_temp.verified_periods from public,anon,authenticated,service_role;

create function pg_temp.archive_verified_batch(expected jsonb, proofs jsonb)
returns integer language plpgsql security invoker set search_path='' as $fn$
declare
  actual jsonb;
  now_ms bigint := floor(extract(epoch from clock_timestamp())*1000)::bigint;
  target_count integer;
  expected_count integer;
  inserted integer;
begin
  -- Operator-only. Never expose this function through the public API.
  if current_user <> 'postgres' then raise exception 'archive_operator_required'; end if;
  if not pg_try_advisory_xact_lock(732604,1701) then raise exception 'archive_busy'; end if;
  -- synthetic only: no live table access
  lock table pg_temp.verified_periods in share row exclusive mode nowait;
  actual := pg_temp.snapshot();
  if expected is null or actual is null or jsonb_typeof(expected) <> 'object'
     or actual - 'checkedAt' is distinct from expected - 'checkedAt'
     or (expected->>'checkedAt' ~ '^[0-9]{13}$') is distinct from true
     or (expected->>'checkedAt')::bigint not between now_ms-60000 and now_ms
     or actual->>'project' is distinct from 'axlfbhiedcrefyffmfvs'
     or actual->'fixtureCount' is distinct from '1'::jsonb
     or actual->'fixtureMarked' is distinct from 'true'::jsonb
     or actual->'release' is distinct from 'false'::jsonb
     or actual->'binding' is distinct from 'false'::jsonb
     or actual->'enforcement' is distinct from 'false'::jsonb
     or actual->'grace' is distinct from 'false'::jsonb
     or actual->'windows' is distinct from '0'::jsonb
     or actual->'crossAccountSeries' is distinct from '0'::jsonb
     or jsonb_typeof(proofs) is distinct from 'array'
  then raise exception 'archive_scope_or_snapshot_changed'; end if;
  expected_count := jsonb_array_length(proofs);
  if expected_count not between 1 and 12 then raise exception 'archive_batch_size'; end if;
  if jsonb_typeof(actual->'receipts') is distinct from 'array'
     or jsonb_typeof(actual->'notices') is distinct from 'array'
     or jsonb_array_length(actual->'receipts') not between 2 and 1000
     or jsonb_array_length(actual->'notices') not between 1 and 1000 then raise exception 'archive_snapshot_shape'; end if;

  -- Independently derive exactly the bounded whole-period gaps, with no entitlement writes.
  with r as (
    select * from jsonb_to_recordset(actual->'receipts') as x(
      transaction text, original text, account uuid, product text, purchase bigint, expiry bigint, signed bigint, invalidated boolean)
  ), n as (
    select * from jsonb_to_recordset(actual->'notices') as x(
      notification uuid, transaction text, original text, environment text, signed bigint, type text, kind text, phase text)
  ), ordered as (
    select *,lead(purchase) over(order by purchase) next_purchase,
      lead(expiry) over(order by purchase) next_expiry,lead(invalidated) over(order by purchase) next_invalidated from r
  ), missing as (
    select * from n where type in ('SUBSCRIBED','DID_RENEW') and not exists(select from r where r.transaction=n.transaction)
  ), gaps as (
    select g as purchase, g+1800000 as expiry
    from ordered cross join lateral generate_series(expiry,least(next_purchase-1800000,expiry+41400000),1800000) g
    where not invalidated and not next_invalidated and next_purchase-expiry between 1800000 and 43200000
      and expiry-purchase=1800000 and next_expiry-next_purchase=1800000 and (next_purchase-expiry)%1800000=0
  ), targets as (
    select m.*,g.purchase,g.expiry from missing m join gaps g on m.signed between g.purchase-90000 and g.purchase
    where m.type='DID_RENEW' and m.kind='reconcile' and m.phase is null and m.environment='Sandbox'
      and (select count(*) from n nn where nn.transaction=m.transaction)=1
  ), p as (
    select * from jsonb_to_recordset(proofs) as x(transaction text,original text,account uuid,product text,
      notification uuid,purchase bigint,expiry bigint,signed bigint,"proofSha256" text)
  ), latest as (select * from r order by purchase desc limit 1)
  select case when
    (select count(*) from missing)=expected_count
    and (select count(*) from gaps)=expected_count
    and (select count(*) from targets)=expected_count
    and (select count(distinct purchase) from targets)=expected_count
    and (select count(distinct transaction) from targets)=expected_count
    and (select count(distinct transaction) from p)=expected_count
    and (select count(distinct "proofSha256") from p)=expected_count
    and (select count(distinct original) from r)=1
    and (select count(distinct transaction) from r)=(select count(*) from r)
    and (select count(distinct notification) from n)=(select count(*) from n)
    and (select count(*) from r where not invalidated and purchase<=now_ms and expiry>now_ms)=1
    and exists(select from latest where not invalidated and purchase<=now_ms and expiry>now_ms)
    and not exists(select from ordered where expiry>next_purchase)
    and not exists(select from r where account::text is distinct from actual->>'account'
      or product is distinct from 'com.rfgforge.solapath.family.monthly' or expiry<=purchase
      or purchase>now_ms or signed>now_ms+60000 or invalidated is null)
    and not exists(select from n where environment is distinct from 'Sandbox'
      or original is distinct from (select original from latest) or signed>now_ms+60000)
    and not exists(select from n,latest l where
      (n.transaction=l.transaction and n.type in ('REFUND','REVOKE','EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED'))
      or (n.transaction<>l.transaction and n.signed>=l.purchase and n.type in ('SUBSCRIBED','EXPIRED','REVOKE')))
    and not exists(select from p where account::text is distinct from actual->>'account'
       or original is distinct from (select original from latest)
       or product is distinct from 'com.rfgforge.solapath.family.monthly'
       or signed is null or signed<purchase or signed>now_ms+60000
       or "proofSha256" is null or "proofSha256" !~ '^[0-9a-f]{64}$'
       or expiry>(select purchase from latest)
       or not exists(select from targets t where t.transaction=p.transaction and t.original=p.original
          and t.notification=p.notification and t.purchase=p.purchase and t.expiry=p.expiry))
    then expected_count else 0 end into target_count;
  if target_count <> expected_count then raise exception 'archive_evidence_mismatch'; end if;
  -- No conflict handling or update: a duplicate fails and rolls back the whole transaction.
  insert into pg_temp.verified_periods(transaction_id,original_id,account_id,product_id,notification_id,
    purchase_ms,expiry_ms,signed_ms,proof_sha256)
  select transaction,original,account,product,notification,purchase,expiry,signed,"proofSha256"
  from jsonb_to_recordset(proofs) as x(transaction text,original text,account uuid,product text,notification uuid,
    purchase bigint,expiry bigint,signed bigint,"proofSha256" text);
  get diagnostics inserted=row_count;
  if inserted<>expected_count then raise exception 'archive_incomplete'; end if;
  return inserted;
end
$fn$;
revoke all on function pg_temp.archive_verified_batch(jsonb,jsonb) from public,anon,authenticated,service_role;

insert into pg_temp.archive_fixture
with b as(select floor(extract(epoch from clock_timestamp())*1000)::bigint-12601000 as t),
r as(select jsonb_agg(jsonb_build_object('transaction',(100+n)::text,'original','811','account','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','product','com.rfgforge.solapath.family.monthly','purchase',t+n*1800000,'expiry',t+(n+1)*1800000,'signed',t+n*1800000,'invalidated',false) order by n) receipts from b cross join unnest(array[0,2,5,7]) n),
s as(select jsonb_agg(jsonb_build_object('notification',('bbbbbbbb-bbbb-bbbb-bbbb-'||lpad(n::text,12,'0')),'transaction',(100+n)::text,'original','811','environment','Sandbox','signed',t+n*1800000-50000,'type','DID_RENEW','kind','reconcile','phase',null) order by n) notices from b cross join unnest(array[1,3,4,6,7]) n),
p as(select jsonb_agg(jsonb_build_object('transaction',(100+n)::text,'original','811','account','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','product','com.rfgforge.solapath.family.monthly','notification',('bbbbbbbb-bbbb-bbbb-bbbb-'||lpad(n::text,12,'0')),'purchase',t+n*1800000,'expiry',t+(n+1)*1800000,'signed',t+n*1800000+10,'proofSha256',repeat(n::text,64)) order by n) proofs from b cross join unnest(array[1,3,4,6]) n)
select jsonb_build_object('project','axlfbhiedcrefyffmfvs','fixtureCount',1,'fixtureMarked',true,'account','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','release',false,'binding',false,'enforcement',false,'grace',false,'windows',0,'crossAccountSeries',0,'checkedAt',floor(extract(epoch from clock_timestamp())*1000)::bigint,'receipts',r.receipts,'notices',s.notices),p.proofs from r,s,p;
create temp table checks(name text,passed bool);
create function pg_temp.reject(label text, expected jsonb, proofs jsonb) returns void language plpgsql set search_path='' as $$
begin
  begin
    perform pg_temp.archive_verified_batch(expected,proofs);
    -- subtransaction rollback even if unexpectedly accepted
    raise exception 'unexpected_accept';
  exception when others then
    insert into pg_temp.checks values(label,sqlerrm<>'unexpected_accept');
  end;
end$$;
select pg_temp.reject('changed project',jsonb_set(snapshot,'{project}','"other"'::jsonb),proofs) from pg_temp.archive_fixture;
select pg_temp.reject('changed fixtureCount',jsonb_set(snapshot,'{fixtureCount}','2'::jsonb),proofs) from pg_temp.archive_fixture;
select pg_temp.reject('changed fixtureMarked',jsonb_set(snapshot,'{fixtureMarked}','false'::jsonb),proofs) from pg_temp.archive_fixture;
select pg_temp.reject('changed release',jsonb_set(snapshot,'{release}','true'::jsonb),proofs) from pg_temp.archive_fixture;
select pg_temp.reject('changed binding',jsonb_set(snapshot,'{binding}','true'::jsonb),proofs) from pg_temp.archive_fixture;
select pg_temp.reject('changed enforcement',jsonb_set(snapshot,'{enforcement}','true'::jsonb),proofs) from pg_temp.archive_fixture;
select pg_temp.reject('changed grace',jsonb_set(snapshot,'{grace}','true'::jsonb),proofs) from pg_temp.archive_fixture;
select pg_temp.reject('changed windows',jsonb_set(snapshot,'{windows}','1'::jsonb),proofs) from pg_temp.archive_fixture;
select pg_temp.reject('changed crossAccountSeries',jsonb_set(snapshot,'{crossAccountSeries}','1'::jsonb),proofs) from pg_temp.archive_fixture;
select pg_temp.reject('changed checkedAt',jsonb_set(snapshot,'{checkedAt}','0'::jsonb),proofs) from pg_temp.archive_fixture;
select pg_temp.reject('changed account',jsonb_set(snapshot,'{account}','"cccccccc-cccc-cccc-cccc-cccccccccccc"'::jsonb),proofs) from pg_temp.archive_fixture;
select pg_temp.reject('missing time',snapshot-'checkedAt',proofs) from pg_temp.archive_fixture;
select pg_temp.reject('null time',jsonb_set(snapshot,'{checkedAt}','null'::jsonb),proofs) from pg_temp.archive_fixture;
select pg_temp.reject('null proof',snapshot,null) from pg_temp.archive_fixture;
select pg_temp.reject('empty proof',snapshot,'[]'::jsonb) from pg_temp.archive_fixture;
select pg_temp.reject('partial batch',snapshot,proofs-0) from pg_temp.archive_fixture;
select pg_temp.reject('duplicate proof',snapshot,proofs||jsonb_build_array(proofs->0)) from pg_temp.archive_fixture;
select pg_temp.reject('wrong transaction',snapshot,jsonb_set(proofs,'{0,transaction}','"232"'::jsonb)) from pg_temp.archive_fixture;
select pg_temp.reject('wrong original',snapshot,jsonb_set(proofs,'{0,original}','"812"'::jsonb)) from pg_temp.archive_fixture;
select pg_temp.reject('wrong account',snapshot,jsonb_set(proofs,'{0,account}','"cccccccc-cccc-cccc-cccc-cccccccccccc"'::jsonb)) from pg_temp.archive_fixture;
select pg_temp.reject('wrong product',snapshot,jsonb_set(proofs,'{0,product}','"other"'::jsonb)) from pg_temp.archive_fixture;
select pg_temp.reject('wrong notification',snapshot,jsonb_set(proofs,'{0,notification}','"cccccccc-cccc-cccc-cccc-cccccccccccc"'::jsonb)) from pg_temp.archive_fixture;
select pg_temp.reject('wrong purchase',snapshot,jsonb_set(proofs,'{0,purchase}','0'::jsonb)) from pg_temp.archive_fixture;
select pg_temp.reject('wrong expiry',snapshot,jsonb_set(proofs,'{0,expiry}','0'::jsonb)) from pg_temp.archive_fixture;
select pg_temp.reject('wrong signed',snapshot,jsonb_set(proofs,'{0,signed}','0'::jsonb)) from pg_temp.archive_fixture;
select pg_temp.reject('wrong proofSha256',snapshot,jsonb_set(proofs,'{0,proofSha256}','"bogus"'::jsonb)) from pg_temp.archive_fixture;
select pg_temp.reject('missing digest',snapshot,jsonb_set(proofs,'{0}',(proofs->0)-'proofSha256')) from pg_temp.archive_fixture;
select pg_temp.reject('duplicate digest',snapshot,jsonb_set(proofs,'{0,proofSha256}',proofs->1->'proofSha256')) from pg_temp.archive_fixture;
update pg_temp.archive_fixture set snapshot=jsonb_set(snapshot,'{release}','true'::jsonb);
select pg_temp.reject('actual release',snapshot,proofs) from pg_temp.archive_fixture;
update pg_temp.archive_fixture set snapshot=jsonb_set(snapshot,'{release}','false'::jsonb);
update pg_temp.archive_fixture set snapshot=jsonb_set(snapshot,'{grace}','true'::jsonb);
select pg_temp.reject('actual grace',snapshot,proofs) from pg_temp.archive_fixture;
update pg_temp.archive_fixture set snapshot=jsonb_set(snapshot,'{grace}','false'::jsonb);
update pg_temp.archive_fixture set snapshot=jsonb_set(snapshot,'{windows}','1'::jsonb);
select pg_temp.reject('actual windows',snapshot,proofs) from pg_temp.archive_fixture;
update pg_temp.archive_fixture set snapshot=jsonb_set(snapshot,'{windows}','0'::jsonb);
update pg_temp.archive_fixture set snapshot=jsonb_set(snapshot,'{fixtureMarked}','false'::jsonb);
select pg_temp.reject('actual fixtureMarked',snapshot,proofs) from pg_temp.archive_fixture;
update pg_temp.archive_fixture set snapshot=jsonb_set(snapshot,'{fixtureMarked}','true'::jsonb);
update pg_temp.archive_fixture set snapshot=jsonb_set(snapshot,'{crossAccountSeries}','1'::jsonb);
select pg_temp.reject('actual crossAccountSeries',snapshot,proofs) from pg_temp.archive_fixture;
update pg_temp.archive_fixture set snapshot=jsonb_set(snapshot,'{crossAccountSeries}','0'::jsonb);
insert into pg_temp.checks select 'no invalid writes',count(*)=0 from pg_temp.verified_periods;
insert into pg_temp.checks select 'archive exact valid batch',pg_temp.archive_verified_batch(snapshot,proofs)=4 from pg_temp.archive_fixture;
insert into pg_temp.checks select 'exactly four archive rows',count(*)=4 from pg_temp.verified_periods;
insert into pg_temp.checks select 'all historical, no current',max(expiry_ms)<=(select (snapshot->'receipts'->3->>'purchase')::bigint from pg_temp.archive_fixture) from pg_temp.verified_periods;
insert into pg_temp.checks select 'source receipt count unchanged',jsonb_array_length(snapshot->'receipts')=4 from pg_temp.archive_fixture;
select pg_temp.reject('replay batch',snapshot,proofs) from pg_temp.archive_fixture;
insert into pg_temp.checks select 'still four after replay',count(*)=4 from pg_temp.verified_periods;
select count(*) total,count(*) filter(where passed) passed,coalesce(jsonb_agg(name) filter(where not passed),'[]'::jsonb) failed from pg_temp.checks;
rollback;