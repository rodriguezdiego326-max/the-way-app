begin;
create temp table studio_clock(purchase timestamptz,signed timestamptz);
insert into studio_clock values(clock_timestamp()+interval '40 seconds',clock_timestamp());
create temp table staging_sandbox_membership_fixture(singleton bool,account_id uuid);
create temp table test_users(id uuid,raw_app_meta_data jsonb,deleted_at timestamptz,banned_until timestamptz);
create temp table customer_sandbox_receipts(transaction_id text,original_id text,account_id uuid,product_id text,purchased_at timestamptz,expires_at timestamptz,invalidated bool);
create temp table notification_inbox(environment text,notification_id uuid,payload_hash text,signed_at timestamptz,notification_type text,kind text,original_transaction_id text,transaction_id text,state text,unique(environment,notification_id));
create temp table feature_enforcement_config(singleton bool,enabled bool);
create temp table purchase_binding_config(singleton bool,enabled bool);
create temp table grace_config(singleton bool,enabled bool);
create temp table release_config(enabled bool);
create temp table customer_sandbox_window(id int);
create temp table checks(label text,passed bool);
insert into staging_sandbox_membership_fixture values(true,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
insert into test_users values('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','{"solapath_fixture":"staging-family-expiry-v1"}',null,null);
insert into feature_enforcement_config values(true,false);
insert into purchase_binding_config values(true,false);
insert into grace_config values(true,false);
insert into release_config values(false);
insert into customer_sandbox_receipts
select '100','10','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','com.rfgforge.solapath.family.monthly',purchase-interval '30 min',purchase,false from studio_clock;
create function pg_temp.release_enabled() returns boolean language sql stable as $$select enabled from pg_temp.release_config$$;
create function pg_temp.uid(n int) returns uuid language sql immutable as $$select ('00000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid$$;
CREATE OR REPLACE FUNCTION pg_temp.record_notification(p_environment text, p_id uuid, p_hash text, p_signed timestamp with time zone, p_type text, p_kind text, p_original text, p_transaction text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare old pg_temp.notification_inbox%rowtype;
begin
 if p_environment is null or p_environment not in ('Production','Sandbox')
 or p_id is null or p_hash is null or p_hash !~ '^[a-f0-9]{64}$'
 or p_signed is null or not pg_catalog.isfinite(p_signed)
 or p_signed > pg_catalog.clock_timestamp()+interval '60 seconds'
 or p_type is null or p_type !~ '^[A-Z_]{1,64}$'
 or p_kind is null or p_kind not in ('reconcile','test','manual_review')
 or (p_kind='reconcile' and (p_original is null or p_original !~ '^[0-9]{1,30}$'
                           or p_transaction is null or p_transaction !~ '^[0-9]{1,30}$'))
 or (p_kind<>'reconcile' and (p_original is not null or p_transaction is not null))
 then return 'conflict'; end if;
 insert into pg_temp.notification_inbox
 (environment,notification_id,payload_hash,signed_at,notification_type,kind,
 original_transaction_id,transaction_id,state)
 values(p_environment,p_id,p_hash,p_signed,p_type,p_kind,p_original,p_transaction,
 case p_kind when 'reconcile' then 'queued' when 'test' then 'recorded' else 'review' end)
 on conflict do nothing;
 if found then return 'stored'; end if;
 select * into old from pg_temp.notification_inbox
 where environment=p_environment and notification_id=p_id;
 if (old.payload_hash,old.signed_at,old.notification_type,old.kind,old.original_transaction_id,old.transaction_id)
 is not distinct from (p_hash,p_signed,p_type,p_kind,p_original,p_transaction)
 then return 'already_stored'; end if;
 return 'conflict';
end; $function$
;
-- Review-only, Staging V2; verified proof evidence, not an entitlement source.
create temp table pg_temp.sandbox_ordinary_renewal_proofs(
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
alter table pg_temp.sandbox_ordinary_renewal_proofs enable row level security;
revoke all on pg_temp.sandbox_ordinary_renewal_proofs from public,anon,authenticated,service_role;
create function pg_temp.record_sandbox_ordinary_proof(
 p_id uuid,p_hash text,p_signed timestamptz,p_type text,p_kind text,p_original text,p_transaction text,
 p_account uuid,p_purchase timestamptz,p_expires timestamptz,p_tx_signed timestamptz,p_tx_hash text)
returns text language plpgsql security definer set search_path='' as $fn$
declare outcome text; now_at timestamptz:=clock_timestamp();
begin
 if pg_temp.release_enabled() is distinct from false then return 'unknown'; end if;
 if not pg_try_advisory_xact_lock(982145,71) then return 'unknown'; end if;
 -- Preserve the existing verified event even when its ordinary proof cannot be retained.
 outcome:=pg_temp.record_notification('Sandbox',p_id,p_hash,p_signed,p_type,p_kind,p_original,p_transaction);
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
  and pg_temp.release_enabled() is false
  and (select enabled from pg_temp.feature_enforcement_config where singleton) is false
  and (select enabled from pg_temp.purchase_binding_config where singleton) is false
  and (select enabled from pg_temp.grace_config where singleton) is false
  and not exists(select from pg_temp.customer_sandbox_window)) is not true then return outcome; end if;
 -- SCOPE_MARKER
 if (select count(*) from pg_temp.staging_sandbox_membership_fixture where singleton)<>1
   or not exists(select from pg_temp.staging_sandbox_membership_fixture f join pg_temp.test_users u on u.id=f.account_id
        where f.singleton and f.account_id=p_account and u.raw_app_meta_data->>'solapath_fixture'='staging-family-expiry-v1'
          and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now_at))
   or not exists(select from pg_temp.customer_sandbox_receipts r where r.original_id=p_original and
        r.account_id=p_account and r.product_id='com.rfgforge.solapath.family.monthly')
   or exists(select from pg_temp.customer_sandbox_receipts r where r.original_id=p_original and
        (r.account_id<>p_account or r.product_id<>'com.rfgforge.solapath.family.monthly'))
   or exists(select from pg_temp.customer_sandbox_receipts r where r.transaction_id=p_transaction
       and (r.original_id<>p_original or r.account_id<>p_account or r.product_id<>'com.rfgforge.solapath.family.monthly'))
   or exists(select from pg_temp.customer_sandbox_receipts r where r.original_id=p_original and
       ((r.transaction_id=p_transaction and (r.purchased_at<>p_purchase or r.expires_at<>p_expires or r.invalidated))
        or (r.transaction_id<>p_transaction and r.purchased_at<p_expires and r.expires_at>p_purchase)))
   or exists(select from pg_temp.notification_inbox i where i.environment='Sandbox' and i.original_transaction_id=p_original
       and i.transaction_id=p_transaction and i.notification_id<>p_id and i.notification_type in ('DID_RENEW','SUBSCRIBED','REFUND','REFUND_REVERSED','REVOKE','EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED'))
 then return outcome; end if;
 -- A previously verified and currently uninvalidated exact predecessor is required.
 -- Do not claim a gap across retry, refund, expiration or new purchase.
 if not exists(select from pg_temp.customer_sandbox_receipts r where
   r.original_id=p_original and r.account_id=p_account and r.product_id='com.rfgforge.solapath.family.monthly'
   and r.transaction_id<>p_transaction and not r.invalidated and r.expires_at=p_purchase
   and not exists(select from pg_temp.notification_inbox i where i.environment='Sandbox'
      and i.original_transaction_id=p_original and i.transaction_id=r.transaction_id and i.notification_type in
      ('REFUND','REFUND_REVERSED','REVOKE','EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED')))
 then return outcome; end if;
 insert into pg_temp.sandbox_ordinary_renewal_proofs(notification_id,transaction_id,original_id,account_id,purchase_at,expires_at,tx_signed_at,tx_hash)
 values(p_id,p_transaction,p_original,p_account,p_purchase,p_expires,p_tx_signed,p_tx_hash) on conflict do nothing;
 if not exists(select from pg_temp.sandbox_ordinary_renewal_proofs a where
  (a.notification_id,a.transaction_id,a.original_id,a.account_id,a.purchase_at,a.expires_at,a.tx_signed_at,a.tx_hash)
  is not distinct from (p_id,p_transaction,p_original,p_account,p_purchase,p_expires,p_tx_signed,p_tx_hash))
 then raise exception 'Conflicting ordinary renewal proof'; end if;
 return outcome;
end
$fn$;
revoke all on function pg_temp.record_sandbox_ordinary_proof(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz,text)
 from public,anon,authenticated,service_role;
grant execute on function pg_temp.record_sandbox_ordinary_proof(uuid,text,timestamptz,text,text,text,text,uuid,timestamptz,timestamptz,timestamptz,text) to service_role;

create function pg_temp.attempt(n int, account uuid default 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
 original text default '10',tx text default null,off_s int default 0,duration_s int default 1800,
 tx_hash text default repeat('a',64),kind text default 'reconcile',typ text default 'DID_RENEW')
returns text language sql as $$
select pg_temp.record_sandbox_ordinary_proof(pg_temp.uid(n),repeat('b',64),c.signed,typ,kind,original,
 coalesce(tx,(100+n)::text),account,c.purchase+make_interval(secs=>off_s),
 c.purchase+make_interval(secs=>off_s+duration_s),c.signed,tx_hash)
from pg_temp.studio_clock c
$$;
create function pg_temp.denied(label text,n int,account uuid default 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
 original text default '10',tx text default null,off_s int default 0,duration_s int default 1800,
 tx_hash text default repeat('a',64),kind text default 'reconcile',typ text default 'DID_RENEW')
returns void language plpgsql as $$
declare result text;
begin
 result:=pg_temp.attempt(n,account,original,tx,off_s,duration_s,tx_hash,kind,typ);
 insert into pg_temp.checks values(label,result in('stored','already_stored') and not exists(
  select from pg_temp.sandbox_ordinary_renewal_proofs where notification_id=pg_temp.uid(n)));
end$$;
select pg_temp.denied('foreign account',2,account=>'cccccccc-cccc-cccc-cccc-cccccccccccc');
select pg_temp.denied('foreign lineage',3,original=>'99');
select pg_temp.denied('off by one expiry',4,duration_s=>1801);
select pg_temp.denied('future receipt too far',5,off_s=>120);
select pg_temp.denied('expired period',6,off_s=>-2000);
select pg_temp.denied('bad digest',7,tx_hash=>'not-a-hash');
select pg_temp.denied('null digest',8,tx_hash=>null);
select pg_temp.denied('nonordinary',9,typ=>'SUBSCRIBED');
update pg_temp.feature_enforcement_config set enabled=true;
select pg_temp.denied('enforcement on',10);
update pg_temp.feature_enforcement_config set enabled=false;
update pg_temp.purchase_binding_config set enabled=true;
select pg_temp.denied('binding on',11);
update pg_temp.purchase_binding_config set enabled=false;
update pg_temp.grace_config set enabled=true;
select pg_temp.denied('grace on',12);
update pg_temp.grace_config set enabled=false;
insert into pg_temp.customer_sandbox_window values(1);
select pg_temp.denied('window open',13);
delete from pg_temp.customer_sandbox_window;
update pg_temp.test_users set raw_app_meta_data='{}';
select pg_temp.denied('fixture not marked',14);
update pg_temp.test_users set raw_app_meta_data='{"solapath_fixture":"staging-family-expiry-v1"}';
update pg_temp.test_users set banned_until=clock_timestamp()+interval '1 day';
select pg_temp.denied('fixture banned',15);
update pg_temp.test_users set banned_until=null;
update pg_temp.customer_sandbox_receipts set invalidated=true;
select pg_temp.denied('invalidated predecessor',16);
update pg_temp.customer_sandbox_receipts set invalidated=false;
update pg_temp.customer_sandbox_receipts set expires_at=expires_at-interval '1 sec';
select pg_temp.denied('missing exact predecessor',17);
update pg_temp.customer_sandbox_receipts set expires_at=expires_at+interval '1 sec';
update pg_temp.customer_sandbox_receipts set product_id='other';
select pg_temp.denied('wrong predecessor product',18);
update pg_temp.customer_sandbox_receipts set product_id='com.rfgforge.solapath.family.monthly';
insert into pg_temp.customer_sandbox_receipts select '950','99','cccccccc-cccc-cccc-cccc-cccccccccccc','com.rfgforge.solapath.family.monthly',purchase,purchase+interval '30 min',false from pg_temp.studio_clock;
select pg_temp.denied('same tx foreign lineage',19,tx=>'950');
delete from pg_temp.customer_sandbox_receipts where transaction_id='950';
insert into pg_temp.notification_inbox select 'Sandbox',pg_temp.uid(900),repeat('c',64),signed,'REFUND','reconcile','10','120','queued' from pg_temp.studio_clock;
select pg_temp.denied('current refund',20);
delete from pg_temp.notification_inbox where notification_id=pg_temp.uid(900);
insert into pg_temp.notification_inbox select 'Sandbox',pg_temp.uid(901),repeat('c',64),signed,'DID_RENEW','reconcile','10','121','queued' from pg_temp.studio_clock;
select pg_temp.denied('duplicate renewal notice',21);
delete from pg_temp.notification_inbox where notification_id=pg_temp.uid(901);
insert into pg_temp.notification_inbox select 'Sandbox',pg_temp.uid(902),repeat('c',64),signed,'EXPIRED','reconcile','10','100','queued' from pg_temp.studio_clock;
select pg_temp.denied('prior adverse lifecycle',22);
delete from pg_temp.notification_inbox where notification_id=pg_temp.uid(902);
update pg_temp.release_config set enabled=true;
insert into pg_temp.checks select 'release on refuses new event',pg_temp.attempt(23)='unknown';
insert into pg_temp.checks select 'no metadata write under release',not exists(select from pg_temp.notification_inbox where notification_id=pg_temp.uid(23));
update pg_temp.release_config set enabled=false;
insert into pg_temp.checks select 'no forbidden proof rows',count(*)=0 from pg_temp.sandbox_ordinary_renewal_proofs;
insert into pg_temp.checks select 'valid verified ordinary before boundary',pg_temp.attempt(1)='stored';
insert into pg_temp.checks select 'one proof exactly',count(*)=1 from pg_temp.sandbox_ordinary_renewal_proofs;
insert into pg_temp.checks select 'valid replay stable',pg_temp.attempt(1)='already_stored';
do $$begin
 begin perform pg_temp.attempt(1,tx_hash=>repeat('f',64));raise exception 'unexpected_accept';
 exception when others then insert into pg_temp.checks values('conflicting replay rejected',sqlerrm='Conflicting ordinary renewal proof');end;
 begin perform pg_temp.attempt(24,tx_hash=>repeat('d',64));raise exception 'unexpected_accept';
 exception when others then insert into pg_temp.checks values('conflicting same period rejected',sqlerrm='Conflicting ordinary renewal proof');end;
end$$;
insert into pg_temp.checks select 'conflicting new event rolled back',not exists(select from pg_temp.notification_inbox where notification_id=pg_temp.uid(24));
insert into pg_temp.checks select 'one unchanged proof after conflict',count(*)=1 and min(tx_hash)=repeat('a',64) from pg_temp.sandbox_ordinary_renewal_proofs;
insert into pg_temp.checks select 'source receipt unchanged',count(*)=1 and min(transaction_id)='100' from pg_temp.customer_sandbox_receipts;
select count(*) total,count(*) filter(where passed) passed,coalesce(jsonb_agg(label) filter(where passed is not true),'[]'::jsonb) failed from pg_temp.checks;
rollback;
