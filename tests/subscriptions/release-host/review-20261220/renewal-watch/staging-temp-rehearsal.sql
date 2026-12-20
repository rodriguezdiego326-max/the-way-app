begin;
create temp table clock_input(checked_at timestamptz);
create temp table receipt_input(transaction_id text, original_id text, purchased_at timestamptz,expires_at timestamptz,signed_at timestamptz,recorded_at timestamptz,invalidated bool);
create temp table notice_input(transaction_id text,original_transaction_id text,environment text,notification_type text,kind text,signed_at timestamptz,received_at timestamptz,phase text);
create temp table scope_input(verified bool);
create temp table checks(label text, passed bool);
insert into clock_input values('2026-12-20 20:00:00+00');
insert into scope_input values(true);
insert into receipt_input values('10','1','2026-12-20 19:00','2026-12-20 19:30','2026-12-20 19:00','2026-12-20 19:10',false),
('11','1','2026-12-20 19:30','2026-12-20 20:00','2026-12-20 19:30','2026-12-20 19:33',false);
insert into notice_input values('10','1','Sandbox','DID_RENEW','reconcile','2026-12-20 18:59:50','2026-12-20 18:59:55',null),
('11','1','Sandbox','DID_RENEW','reconcile','2026-12-20 19:29:50','2026-12-20 19:29:55',null);
create function pg_temp.watch() returns jsonb language sql stable set search_path='' as $$
with clock as(select * from pg_temp.clock_input),
 raw_receipts as(select r.* from pg_temp.receipt_input r cross join clock c where r.recorded_at<=c.checked_at),
 raw_notices as(select n.* from pg_temp.notice_input n cross join clock c where n.received_at<=c.checked_at),
 scope as(select * from pg_temp.scope_input),
latest as (
  select * from raw_receipts order by purchased_at desc,signed_at desc,transaction_id desc limit 1
), ordinary as (
  select n.* from raw_notices n where n.environment='Sandbox' and n.kind='reconcile'
    and n.notification_type in ('DID_RENEW','SUBSCRIBED') and n.phase is null
), pending as (
  select o.* from ordinary o where not exists(select from raw_receipts r where r.transaction_id=o.transaction_id
    and r.original_id=o.original_transaction_id)
), period as (
  select c.checked_at,l.transaction_id,l.original_id,l.purchased_at,l.expires_at,l.recorded_at,l.invalidated,
   (select count(*) from ordinary o where o.transaction_id=l.transaction_id and o.original_transaction_id=l.original_id) paired,
   (select min(received_at) from ordinary o where o.transaction_id=l.transaction_id and o.original_transaction_id=l.original_id) notice_received_at,
   exists(select from raw_notices n where n.original_transaction_id=l.original_id and (
       (n.transaction_id=l.transaction_id and n.notification_type in ('REFUND','REFUND_REVERSED','REVOKE','EXPIRED','DID_FAIL_TO_RENEW','GRACE_PERIOD_EXPIRED'))
       or (n.transaction_id is distinct from l.transaction_id and n.signed_at>=l.purchased_at and n.notification_type in ('SUBSCRIBED','EXPIRED','REVOKE'))
   )) conflict
  from clock c left join latest l on true
), facts as (
  select p.*,s.verified,
    (select count(*) from raw_receipts) receipts,
    (select count(distinct original_id) from raw_receipts) series,
    (select count(*) from raw_receipts r where not r.invalidated and r.purchased_at<=p.checked_at and r.expires_at>p.checked_at) active_receipts,
    (select count(*) from pending n where n.signed_at<p.purchased_at) historical_notices_awaiting_receipt,
    (select count(*) from pending n where n.signed_at>=p.purchased_at) recent_notices_awaiting_receipt,
    (select min(received_at) from pending n where n.signed_at>=p.purchased_at) recent_notice_received_at,
    (select count(*) from pending n where n.signed_at>=p.purchased_at and n.signed_at between p.expires_at-interval '90 seconds' and p.expires_at+interval '90 seconds'
      and n.notification_type='DID_RENEW' and n.original_transaction_id=p.original_id
      and (select count(*) from raw_notices x where x.transaction_id=n.transaction_id)=1) exact_ordinary_boundary_candidates,
    exists(select from raw_receipts x join raw_receipts y on x.transaction_id<>y.transaction_id and x.original_id=y.original_id
      and x.purchased_at<y.expires_at and y.purchased_at<x.expires_at) overlapping_receipts
  from period p cross join scope s
), classified as (
 select *,case
  when verified is not true then 'SCOPE_MISMATCH'
  when receipts=0 then 'SIGNED_FIXTURE_REQUIRED'
  when series<>1 or overlapping_receipts or active_receipts>1 then 'REVIEW_SCOPE_OR_PERIOD_CONFLICT'
  when invalidated is not false or conflict then 'REVIEW_LIFECYCLE_EVENT'
  when purchased_at>checked_at or paired<>1 then 'REVIEW_RECEIPT_OR_NOTICE'
  when active_receipts=1 and recent_notices_awaiting_receipt=0 then 'CURRENT_RECEIPT_MATCHED'
  when recent_notices_awaiting_receipt>1 or recent_notices_awaiting_receipt<>exact_ordinary_boundary_candidates then 'REVIEW_UNMATCHED_RECENT_NOTICE'
  when active_receipts=1 and recent_notices_awaiting_receipt=1 then 'NEXT_BOUNDARY_NOTICE_RECEIVED'
  when active_receipts=0 and recent_notices_awaiting_receipt=1 and checked_at>=expires_at+interval '2 minutes' then 'CURRENT_RECEIPT_OVERDUE'
  when active_receipts=0 and recent_notices_awaiting_receipt=1 then 'CURRENT_RECEIPT_AWAITING'
  else 'NO_CURRENT_RECEIPT_NO_ORDINARY_SUCCESSOR'
 end status
 from facts
)
select jsonb_build_object('checked_at',checked_at,'status',status,
 'scope_verified',verified,'recorded_receipts',receipts,'current_receipts',active_receipts,
 'historical_notices_awaiting_receipt',historical_notices_awaiting_receipt,
 'recent_notices_awaiting_receipt',recent_notices_awaiting_receipt,
 'latest_paid_end',expires_at,'latest_recorded_at',recorded_at,
 'latest_notice_received_at',notice_received_at,
 'recent_notice_received_at',recent_notice_received_at,
 'latest_notice_to_receipt_seconds',case when paired=1 then round(extract(epoch from recorded_at-notice_received_at)) end,
 'latest_post_boundary_recording_delay_seconds',case when paired=1 then greatest(0,round(extract(epoch from recorded_at-purchased_at))) end
) regular_sandbox_renewal_watch from classified
$$;
create function pg_temp.assert_status(label text,expected text) returns void language sql as $$
insert into pg_temp.checks values(label,pg_temp.watch()->>'status'=expected)
$$;
update clock_input set checked_at='2026-12-20 19:59:00+00';
select pg_temp.assert_status('current matched','CURRENT_RECEIPT_MATCHED');
insert into checks select 'latest receipt lag 185 seconds',(pg_temp.watch()->>'latest_notice_to_receipt_seconds')::int=185;
insert into notice_input values('12','1','Sandbox','DID_RENEW','reconcile','2026-12-20 19:59:40+00','2026-12-20 19:59:40+00',null);
select pg_temp.assert_status('future arrival not visible','CURRENT_RECEIPT_MATCHED');
update clock_input set checked_at='2026-12-20 19:59:50+00';
select pg_temp.assert_status('early successor notice','NEXT_BOUNDARY_NOTICE_RECEIVED');
update clock_input set checked_at='2026-12-20 20:00:05+00';
select pg_temp.assert_status('at boundary current receipt awaiting','CURRENT_RECEIPT_AWAITING');
update clock_input set checked_at='2026-12-20 20:02:00+00';
select pg_temp.assert_status('two minutes overdue','CURRENT_RECEIPT_OVERDUE');
update clock_input set checked_at='2026-12-20 20:16:00+00';
select pg_temp.assert_status('still overdue 16 minutes','CURRENT_RECEIPT_OVERDUE');
insert into receipt_input values('12','1','2026-12-20 20:00','2026-12-20 20:30','2026-12-20 20:00','2026-12-20 20:16',false);
select pg_temp.assert_status('reopening records current','CURRENT_RECEIPT_MATCHED');
insert into checks select 'actual delay 960s',(pg_temp.watch()->>'latest_post_boundary_recording_delay_seconds')::int=960;
insert into notice_input values('9','1','Sandbox','DID_RENEW','reconcile','2026-12-20 18:30:00+00','2026-12-20 18:30:00+00',null);
select pg_temp.assert_status('historical gap does not impersonate current','CURRENT_RECEIPT_MATCHED');
insert into checks select 'historical counter',(pg_temp.watch()->>'historical_notices_awaiting_receipt')::int=1;
update scope_input set verified=false;
select pg_temp.assert_status('invalid scope','SCOPE_MISMATCH');
update scope_input set verified=true;
update clock_input set checked_at='2026-12-20 20:17:00+00';
insert into notice_input values('12','1','Sandbox','REFUND','reconcile','2026-12-20 20:17:00+00','2026-12-20 20:17:00+00',null);
select pg_temp.assert_status('refund supersedes current','REVIEW_LIFECYCLE_EVENT');
delete from notice_input where notification_type='REFUND';
update receipt_input set invalidated=true where transaction_id='12';
select pg_temp.assert_status('invalidated receipt','REVIEW_LIFECYCLE_EVENT');
update receipt_input set invalidated=false where transaction_id='12';
update clock_input set checked_at='2026-12-20 20:29:50+00';
insert into notice_input values('13','1','Sandbox','DID_RENEW','reconcile','2026-12-20 20:29:45+00','2026-12-20 20:29:45+00',null);
select pg_temp.assert_status('early next boundary','NEXT_BOUNDARY_NOTICE_RECEIVED');
insert into notice_input values('13','1','Sandbox','DID_RENEW','reconcile','2026-12-20 20:29:46+00','2026-12-20 20:29:46+00',null);
select pg_temp.assert_status('duplicate pending notice','REVIEW_UNMATCHED_RECENT_NOTICE');
delete from notice_input where transaction_id='13';
insert into notice_input values('14','1','Sandbox','DID_RENEW','reconcile','2026-12-20 20:10:00+00','2026-12-20 20:10:00+00',null);
select pg_temp.assert_status('unmatched recent unrelated time','REVIEW_UNMATCHED_RECENT_NOTICE');
delete from notice_input where transaction_id='14';
insert into notice_input values('12','1','Sandbox','DID_RENEW','reconcile','2026-12-20 20:00:00+00','2026-12-20 20:00:00+00',null);
select pg_temp.assert_status('duplicate paired current notice','REVIEW_RECEIPT_OR_NOTICE');
delete from notice_input where transaction_id='12' and signed_at='2026-12-20 20:00+00';
update clock_input set checked_at='2026-12-20 20:31:00+00';
select pg_temp.assert_status('expired no known renewal','NO_CURRENT_RECEIPT_NO_ORDINARY_SUCCESSOR');
insert into notice_input values('12','1','Sandbox','DID_FAIL_TO_RENEW','reconcile','2026-12-20 20:31:00+00','2026-12-20 20:31:00+00','retry');
select pg_temp.assert_status('retry not counted as ordinary successor','REVIEW_LIFECYCLE_EVENT');
delete from notice_input where notification_type='DID_FAIL_TO_RENEW';
insert into receipt_input values('15','2','2026-12-20 20:30','2026-12-20 21:00','2026-12-20 20:30','2026-12-20 20:30',false);
select pg_temp.assert_status('second lineage','REVIEW_SCOPE_OR_PERIOD_CONFLICT');
delete from receipt_input where transaction_id='15';
insert into receipt_input values('16','1','2026-12-20 20:15','2026-12-20 20:45','2026-12-20 20:15','2026-12-20 20:16',false);
select pg_temp.assert_status('overlap','REVIEW_SCOPE_OR_PERIOD_CONFLICT');
delete from receipt_input where transaction_id='16';
truncate receipt_input;
select pg_temp.assert_status('no receipt','SIGNED_FIXTURE_REQUIRED');
select count(*) total,count(*) filter(where passed) passed,coalesce(jsonb_agg(label) filter(where passed is not true),'[]'::jsonb) failed from checks;
rollback;
