from pathlib import Path
p=Path(__file__).parent
s=(p/'ordinary-proof-core.sql').read_text().replace('billing_candidate.','pg_temp.').replace('auth.users','pg_temp.test_users').replace('create table pg_temp.','create temp table pg_temp.').replace('732604,1701','982145,71')
out=(p/'rehearsal-prefix.sql').read_text()+(p/'rehearsal-record-notification.sql').read_text()+s
out+="""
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
"""
(p/'staging-temp-rehearsal.sql').write_text(out)
