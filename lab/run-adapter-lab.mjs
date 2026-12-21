import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {realpathSync,statSync} from 'node:fs';
import {runPrivateReview} from './private-adapter.mjs';
import {mocks} from './mock-evidence.mjs';
const socket=process.argv[2],bin=process.argv[3];
assert.match(socket,/^\/tmp\/solapath-adapter-[A-Za-z0-9_-]+\/s$/);
assert.equal(realpathSync(socket),socket);assert(statSync(socket).isDirectory());
assert.equal(bin,'/usr/lib/postgresql/17/bin/psql');
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.toUpperCase().startsWith('PG')));
const sql=s=>execFileSync(bin,['-X','-qAt','-v','ON_ERROR_STOP=1','-h',socket,'-p','54379','-U','postgres','-d','solapath_multilineage_lab','-f','-'],{env,encoding:'utf8',input:s,stdio:['pipe','pipe','pipe'],timeout:15000}).trim();
assert.equal(sql("select current_database()||':'||current_user||':'||(inet_server_addr() is null)::text;"),'solapath_multilineage_lab:postgres:true');
const SESSION="'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid",prefix='billing_candidate.';
const snap=()=>JSON.parse(sql('select '+prefix+'ml_snapshot('+SESSION+');'));
const without=(s,keys)=>Object.fromEntries(Object.entries(s).filter(([k])=>!keys.includes(k)));
const baseline=()=>without(snap(),['checkedAt']);
const lit=q=>"'"+JSON.stringify(q).replace(/'/g,"''")+"'::jsonb";
const reset=()=>sql('select '+prefix+'ml_lab_reset();');
function rig(){
 reset();
 const p=JSON.parse(sql('select '+prefix+'ml_lab_proposal();')),m=mocks(p);let submissions=0;
 const args={mode:'DISPOSABLE_TEST',pinnedPolicy:structuredClone(p.snapshot.policy),readSnapshot:async()=>snap(),apple:m.apple,verifier:m.verifier,
 submitDisposableProposal:async q=>{submissions++;return JSON.parse(sql('set standard_conforming_strings=on; select '+prefix+'apply_multilineage_current_review('+lit(q)+','+SESSION+');'))}};
 return {p,m,args,submissions:()=>submissions};
}
{
 const r=rig(),before=baseline(),result=await runPrivateReview(r.args),after=baseline();
 assert.equal(result.status,'DISPOSABLE_APPLIED',JSON.stringify(result));assert.equal(r.submissions(),1);
 assert.deepEqual(without(after,['receipts']),without(before,['receipts']));
 assert.equal(after.receipts.length,before.receipts.length+1);
 assert(before.receipts.every(o=>after.receipts.some(x=>JSON.stringify(x)===JSON.stringify(o))));
 assert(!after.receipts.some(x=>['2005','2006'].includes(x.transaction_id)));
 assert.equal(after.receipts.filter(x=>x.original_id==='100').length,27);
 const state=JSON.parse(sql("select "+prefix+"customer_sandbox('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',"+SESSION+",null);"));
 assert.equal(state.plan,'family');assert.equal(state.checkoutEnabled,false);
 const replay=await runPrivateReview(r.args);assert.equal(replay.status,'HOLD');assert.equal(r.submissions(),1);assert.deepEqual(baseline(),after);
 console.log('PASS real PostgreSQL private handoff, exactly one current synthetic receipt, history/controls unchanged, replay blocked');
}
for(const [label,edit] of [
 ['explicit retry null',r=>r.m.records.newRenewal.isInBillingRetryPeriod=null],
 ['missing retry',r=>delete r.m.records.oldRenewal.isInBillingRetryPeriod],
 ['wrong successor proof',r=>r.m.records['2006'].originalTransactionId='100'],
 ['signed grace requires separate qualification',r=>r.m.records.newRenewal.gracePeriodExpiresDate=Date.now()+60000]
]){
 const r=rig(),before=baseline();edit(r);const result=await runPrivateReview(r.args);
 assert.equal(result.status,'HOLD');assert.equal(r.submissions(),0);assert.deepEqual(baseline(),before);console.log('PASS real PostgreSQL unchanged: '+label);
}
{
 const r=rig(),before=baseline();let reads=0;
 r.args.readSnapshot=async()=>{if(++reads===2)sql("update "+prefix+"notification_inbox set attempts=attempts+1 where transaction_id='2007';");return snap()};
 const result=await runPrivateReview(r.args);assert.equal(result.status,'HOLD');assert.equal(r.submissions(),0);
 const after=baseline();assert.deepEqual(after.receipts,before.receipts);assert.deepEqual(without(after,['notices']),without(before,['notices']));
 console.log('PASS real PostgreSQL second snapshot queue change rejected without submission');
}
{
 const r=rig(),before=baseline(),submit=r.args.submitDisposableProposal;
 let expected;
 r.args.submitDisposableProposal=async q=>{sql("update "+prefix+"customer_sandbox_receipts set recorded_at=recorded_at+interval '1 microsecond' where transaction_id='2004';");expected=baseline();return submit(q)};
 const result=await runPrivateReview(r.args);assert.equal(result.status,'DISPOSABLE_SUBMISSION_UNVERIFIED');assert.equal(r.submissions(),1);assert.deepEqual(baseline(),expected);assert.equal(expected.receipts.length,before.receipts.length);
 console.log('PASS real PostgreSQL locked operator rejects microsecond drift after adapter snapshot, no insertion');
}
console.log('PASS 7/7 private adapter PostgreSQL integration cases');
