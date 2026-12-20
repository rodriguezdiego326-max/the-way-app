from pathlib import Path
p=Path(__file__).parent
s=(p/'regular-sandbox-renewal-watch.sql').read_text()
core=s.split('-- CORE START\n',1)[1].split('-- CORE END',1)[0].rstrip().rstrip(';')
# Test all observations with fixed relative time independent of real customer data.
base="""begin;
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
"""+core+"""
$$;
create function pg_temp.assert_status(label text,expected text) returns void language sql as $$
insert into pg_temp.checks values(label,pg_temp.watch()->>'status'=expected)
$$;
"""
steps=[]
def sql(x):steps.append(x+';')
def check(label,status):sql(f"select pg_temp.assert_status('{label}','{status}')")
def clock(ts):sql(f"update clock_input set checked_at='2026-12-20 {ts}+00'")
def notice(tx,sg,rc=None,typ='DID_RENEW',phase=None):
 sql(f"insert into notice_input values('{tx}','1','Sandbox','{typ}','reconcile','2026-12-20 {sg}+00','2026-12-20 {rc or sg}+00',"+("'"+phase+"'" if phase else 'null')+")")
clock('19:59:00');check('current matched','CURRENT_RECEIPT_MATCHED')
sql("insert into checks select 'latest receipt lag 185 seconds',(pg_temp.watch()->>'latest_notice_to_receipt_seconds')::int=185")
notice('12','19:59:40');check('future arrival not visible','CURRENT_RECEIPT_MATCHED');clock('19:59:50');check('early successor notice','NEXT_BOUNDARY_NOTICE_RECEIVED')
clock('20:00:05');check('at boundary current receipt awaiting','CURRENT_RECEIPT_AWAITING')
clock('20:02:00');check('two minutes overdue','CURRENT_RECEIPT_OVERDUE')
clock('20:16:00');check('still overdue 16 minutes','CURRENT_RECEIPT_OVERDUE')
sql("insert into receipt_input values('12','1','2026-12-20 20:00','2026-12-20 20:30','2026-12-20 20:00','2026-12-20 20:16',false)")
check('reopening records current','CURRENT_RECEIPT_MATCHED')
sql("insert into checks select 'actual delay 960s',(pg_temp.watch()->>'latest_post_boundary_recording_delay_seconds')::int=960")
notice('9','18:30:00');check('historical gap does not impersonate current','CURRENT_RECEIPT_MATCHED')
sql("insert into checks select 'historical counter',(pg_temp.watch()->>'historical_notices_awaiting_receipt')::int=1")
sql("update scope_input set verified=false");check('invalid scope','SCOPE_MISMATCH');sql("update scope_input set verified=true")
clock('20:17:00');notice('12','20:17:00',typ='REFUND');check('refund supersedes current','REVIEW_LIFECYCLE_EVENT');sql("delete from notice_input where notification_type='REFUND'")
sql("update receipt_input set invalidated=true where transaction_id='12'");check('invalidated receipt','REVIEW_LIFECYCLE_EVENT');sql("update receipt_input set invalidated=false where transaction_id='12'")
clock('20:29:50');notice('13','20:29:45');check('early next boundary','NEXT_BOUNDARY_NOTICE_RECEIVED')
notice('13','20:29:46');check('duplicate pending notice','REVIEW_UNMATCHED_RECENT_NOTICE');sql("delete from notice_input where transaction_id='13'")
notice('14','20:10:00');check('unmatched recent unrelated time','REVIEW_UNMATCHED_RECENT_NOTICE');sql("delete from notice_input where transaction_id='14'")
notice('12','20:00:00');check('duplicate paired current notice','REVIEW_RECEIPT_OR_NOTICE');sql("delete from notice_input where transaction_id='12' and signed_at='2026-12-20 20:00+00'")
clock('20:31:00');check('expired no known renewal','NO_CURRENT_RECEIPT_NO_ORDINARY_SUCCESSOR')
notice('12','20:31:00',typ='DID_FAIL_TO_RENEW',phase='retry');check('retry not counted as ordinary successor','REVIEW_LIFECYCLE_EVENT');sql("delete from notice_input where notification_type='DID_FAIL_TO_RENEW'")
sql("insert into receipt_input values('15','2','2026-12-20 20:30','2026-12-20 21:00','2026-12-20 20:30','2026-12-20 20:30',false)");check('second lineage','REVIEW_SCOPE_OR_PERIOD_CONFLICT');sql("delete from receipt_input where transaction_id='15'")
sql("insert into receipt_input values('16','1','2026-12-20 20:15','2026-12-20 20:45','2026-12-20 20:15','2026-12-20 20:16',false)");check('overlap','REVIEW_SCOPE_OR_PERIOD_CONFLICT');sql("delete from receipt_input where transaction_id='16'")
sql("truncate receipt_input");check('no receipt','SIGNED_FIXTURE_REQUIRED')
sql("select count(*) total,count(*) filter(where passed) passed,coalesce(jsonb_agg(label) filter(where passed is not true),'[]'::jsonb) failed from checks")
sql('rollback')
(p/'staging-temp-rehearsal.sql').write_text(base+'\n'.join(steps)+'\n')
