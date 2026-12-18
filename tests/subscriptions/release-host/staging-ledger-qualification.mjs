import {readFileSync} from 'node:fs';
// Offline only. Isolate each rehearsal in a transaction, including its DDL.
import assert from 'node:assert/strict';
import {assemble} from './staging-ledger-assembly.mjs';
import {sqlStatements} from '../../../scripts/assemble-subscription-staging-bootstrap.mjs';

export function checkStagingLedger({test,db,ledgerPreflight,id}){
 const forward=assemble('forward'),rollback=assemble('rollback');
 const preflight=sqlStatements(ledgerPreflight)[2].text;
 const getRows=async sql=>(await db.query(sql)).rows;
 const inspect=()=>getRows(preflight);
 const expectFailure=async(sql,reason)=>{
  await db.exec('savepoint before_attempt');
  try{await assert.rejects(db.exec(sql),reason)}
  finally{await db.exec('rollback to before_attempt; release savepoint before_attempt')}
 };
 const inventory=async()=>getRows(`select relname from pg_class where relnamespace='billing_candidate'::regnamespace and relkind='r' order by relname`);
 const capture=async()=>Promise.all((await inventory()).map(async({relname})=>{
  assert.match(relname,/^[a-z_]+$/);
  return [relname,...await getRows('select to_jsonb(r) as item from billing_candidate.'+relname+' r order by to_jsonb(r)::text')];
 }));
 const trial=(title,run)=>test('Staging ledger '+title,async()=>{
  await db.exec('begin');
  try{
   await db.exec(`
    update billing_candidate.purchase_binding_config set enabled=false;
    update billing_candidate.grace_config set enabled=false;
    update billing_candidate.feature_enforcement_config set enabled=false;
    create table billing_candidate.customer_sandbox_window(singleton boolean);
    create table billing_candidate.customer_sandbox_receipts(dummy text);
    insert into billing_candidate.customer_sandbox_receipts values ('sandbox');
    create table billing_candidate.sandbox_family_grace(dummy text);
    create table billing_candidate.staging_family_apple_sandbox_events(dummy text);
    update billing_candidate.refresh_jobs set state='review',lease_token=null,lease_until=null;
    update billing_candidate.notification_inbox set state='completed',lease_token=null,lease_until=null where kind='reconcile';
    insert into billing_candidate.lineages values ('88101','${id(931)}');
    insert into billing_candidate.notification_inbox
      (environment,notification_id,payload_hash,signed_at,notification_type,kind,original_transaction_id,transaction_id,state)
      values ('Sandbox','${id(932)}',repeat('a',64),statement_timestamp(),'DID_RENEW','reconcile','88101','88102','queued');
   `);
   // The delivered guard is immutable. Substitute only this disposable DB's catalog identity in memory.
   const [,query,original]=forward.match(/if \((select encode[^\n]+)\) is distinct from '([a-f0-9]{64})'/);
   const [{fixture}]=await getRows('select ('+query+') as fixture');
   assert.notEqual(original,fixture);
   await expectFailure(forward,/unexpected staging fingerprint/);
   await expectFailure(rollback,/unexpected staging fingerprint/);
   const up=forward.replace(original,fixture),down=rollback.replace(original,fixture);
   await db.exec(down);
   const before=await inspect();
   assert.equal(before.filter(r=>r.result==='review_body').length,6);
   assert.equal(before.filter(r=>r.result==='missing').length,4);
   await run({up,down,before});
  }finally{await db.exec('rollback')}
 });

 test('Staging ledger read-only timing check verifies state and schedule for all ten examples',async()=>{
  const sql=readFileSync(new URL('./ledger-timing.sql',import.meta.url),'utf8');
  const statements=sqlStatements(sql);
  assert.equal(statements.length,3);
  assert.match(statements[0].text,/^begin read only;/i);
  assert.match(statements[2].text,/^rollback;/i);
  const [,result]=await db.exec(sql);
  assert.equal(result.rows.length,10);
  assert.equal(new Set(result.rows.map(r=>r.label)).size,10);
  assert.deepEqual(result.rows.filter(r=>r.state_ok!==true||r.schedule_ok!==true),[]);
 });

 trial('forward, rollback and reapply preserve every table and verify both fingerprints',async({up,down,before})=>{
  const data=await capture();
  await expectFailure(down,/unexpected candidate/);
  await db.exec(up);
  assert.equal((await inspect()).filter(r=>r.result==='matched').length,16);
  assert.deepEqual(await capture(),data);
  await expectFailure(up,/unexpected baseline/);
  await db.exec(down);
  assert.deepEqual(await inspect(),before);
  assert.deepEqual(await capture(),data);
  await db.exec(up);
  assert.equal((await inspect()).filter(r=>r.result==='matched').length,16);
  assert.deepEqual(await capture(),data);
 });

 trial('halts for active controls, an open Sandbox window and busy workers',async({up,before})=>{
  for(const setup of [
   'update billing_candidate.purchase_binding_config set enabled=true',
   'update billing_candidate.grace_config set enabled=true',
   'update billing_candidate.feature_enforcement_config set enabled=true',
   'insert into billing_candidate.customer_sandbox_window values (true)',
   "update billing_candidate.notification_inbox set environment='Production' where environment='Sandbox' and state='queued'",
   "update billing_candidate.notification_inbox set state='leased',lease_token=gen_random_uuid(),lease_until=statement_timestamp()+interval '1 minute' where state='queued'",
   "insert into billing_candidate.refresh_jobs(original_transaction_id,state) select original_transaction_id,'queued' from billing_candidate.lineages limit 1 on conflict(original_transaction_id) do update set state='queued'"
  ]){
   await db.exec('savepoint scenario; '+setup);
   await expectFailure(up,/controls or queues not idle/);
   assert.deepEqual(await inspect(),before);
   await db.exec('rollback to scenario; release savepoint scenario');
  }
 });

 trial('rejects drift and rolls back mid-update and postcondition failures',async({up,down,before})=>{
  await db.exec('savepoint drift; revoke execute on function billing_candidate.resolve_purchaser(uuid) from service_role');
  await expectFailure(up,/unexpected baseline/);
  await db.exec('rollback to drift; release savepoint drift');
  const broken=up.replace('execute $ddl$create or replace function billing_candidate.resolve_purchaser', "raise exception 'simulated interruption'; execute $ddl$create or replace function billing_candidate.resolve_purchaser");
  await expectFailure(broken,/simulated interruption/);
  assert.deepEqual(await inspect(),before);
  await expectFailure(up.replace("then return 'invalid_clock'", "then return 'wrong_state'"),/unexpected candidate/);
  assert.deepEqual(await inspect(),before);
  await db.exec(up);
  await db.exec('create view billing_candidate.dependency as select billing_candidate.snapshot_state(null::billing_candidate.observations)');
  await expectFailure(down,/other objects depend/);
  assert.equal((await inspect()).filter(r=>r.result==='matched').length,16);
 });
 trial('aligns paid and grace refresh states while retaining expiry and refund denials',async({up})=>{
  const cases=[
   ['91001',1,1,60,'family','fresh'],
   ['91002',1,4,60,'family','fresh'],
   ['91003',7,4,60,'family','refresh_due'],
   ['91004',16,4,60,'free','stale_snapshot'],
   ['91005',7,4,-1,'free','expired'],
   ['91006',3,3,60,'free','verified_denial'],
   ['91007',1,5,60,'free','verified_denial']
  ];
  const now=Date.now(),minutes=n=>new Date(now+n*60000);
  const inspectOne=async key=>(await db.query(
    'select billing_candidate.resolve_purchaser($1) plan,billing_candidate.purchaser_refresh_state($2) status',
    [id(Number(key)),key])).rows[0];
  for(const [key,age,status,end] of cases){
   const account=id(Number(key)),at=minutes(-age);
   await db.query('insert into billing_candidate.lineages values ($1,$2)',[key,account]);
   await db.query('insert into billing_candidate.transaction_owners values ($1,$1)',[key]);
   await db.query(`insert into billing_candidate.observations values
    ($1,$2,$1,$3,$3,'com.rfgforge.solapath.family.monthly',$4,$5,$6,'Production')`,
    [key,account,at,status,minutes(status===1?60:-120),status===1]);
   if(status===4)await db.query('insert into billing_candidate.grace_evidence values($1,$2,$2,$3,true)',[key,at,minutes(end)]);
  }
  // Only this disposable transaction simulates an enabled grace configuration.
  await db.exec('update billing_candidate.grace_config set enabled=true');
  for(const [key,,code,,plan] of cases)
   assert.deepEqual(await inspectOne(key),{plan,status:code===1?'fresh':'verified_denial'});
  await db.exec('update billing_candidate.grace_config set enabled=false');
  const data=await capture();
  await db.exec(up);
  assert.deepEqual(await capture(),data);
  assert.equal((await inspectOne('91002')).plan,'free');
  await db.exec('update billing_candidate.grace_config set enabled=true');
  for(const [key,,,,plan,status] of cases)assert.deepEqual(await inspectOne(key),{plan,status});
  const due=await getRows("select original_transaction_id as k from billing_candidate.plan_purchaser_refresh(100) where original_transaction_id like '9100%' order by k");
  assert.deepEqual(due.map(row=>row.k),['91003','91004','91005']);
  const replay=await db.query(`select billing_candidate.record_observation('91007',$1,'91007',$2,$3,
    'com.rfgforge.solapath.family.monthly',1,$4,true,'Production') result`,[id(91007),minutes(0),minutes(-1),minutes(60)]);
  assert.equal(replay.rows[0].result,'stale');
  assert.equal((await inspectOne('91007')).plan,'free');
 });

}
