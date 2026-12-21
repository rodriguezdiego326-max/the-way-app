import test from 'node:test';
import assert from 'node:assert/strict';
import {runPrivateReview} from './private-adapter.mjs';
import {manufacture,mocks} from './mock-evidence.mjs';
const START=Date.parse('2026-12-20T00:00:00Z');
function rig(){
 const p=manufacture(START),m=mocks(p),submissions=[],snapshots=[structuredClone(p.snapshot),structuredClone(p.snapshot)];let reads=0;
 const args={mode:'DISPOSABLE_TEST',pinnedPolicy:structuredClone(p.snapshot.policy),clock:()=>START,apple:m.apple,verifier:m.verifier,readSnapshot:async()=>snapshots[reads++],submitDisposableProposal:async q=>{submissions.push(q);return {status:'review_current_only',inserted:1,historical_inserted:0,distribution_allowed:false}}};
 return {p,m,args,submissions,snapshots};
}
test('independent terminal, exact anchor, all successors, independent fresh current, one private submission',async()=>{
 const r=rig();assert.equal((await runPrivateReview(r.args)).status,'DISPOSABLE_APPLIED');assert.equal(r.submissions.length,1);
 assert.deepEqual(r.m.calls,['status:100','tx:2004','tx:2005','tx:2006','tx:2007','status:200']);const q=r.submissions[0];
 assert.equal(q.chain.length,3);assert.equal(q.newStatus.renewal.retry,false);assert.deepEqual(q.snapshot,r.snapshots[1]);
});
const cases=[
 ['live mode refused',r=>r.args.mode='LIVE'],
 ['release enabled',r=>r.snapshots[0].release=true],
 ['binding enabled',r=>r.snapshots[0].binding.enabled=true],
 ['grace enabled',r=>r.snapshots[0].grace.enabled=true],
 ['enforcement enabled',r=>r.snapshots[0].enforcement.enabled=true],
 ['checkout window',r=>r.snapshots[0].windows.push({})],
 ['invalid session',r=>r.snapshots[0].sessionValid=false],
 ['stale session',r=>r.snapshots[0].session.not_after='2020-01-01'],
 ['policy drift',r=>r.snapshots[0].policy.old_terminal_tx='123'],
 ['historical microseconds',r=>r.snapshots[0].receipts[0].recorded_at=r.snapshots[0].receipts[0].recorded_at.replace('456Z','457Z')],
 ['alien notice',r=>r.snapshots[0].notices.at(-1).environment='Production'],
 ['foreign receipt',r=>r.snapshots[0].receipts.at(-1).account_id='other'],
 ['active receipt',r=>r.snapshots[0].receipts.at(-1).expires_at=new Date(START+5000).toISOString()],
 ['missing successor',r=>r.snapshots[0].notices.pop()],
 ['unmatched retry evidence',r=>r.snapshots[0].retryEvidence.push({environment:'Sandbox',notification_id:r.snapshots[0].notices.at(-1).notification_id})],
 ['adverse event',r=>r.snapshots[0].notices.at(-1).notification_type='REFUND'],
 ['old wrong status',r=>r.m.old.data[0].lastTransactions[0].status=1],
 ['new wrong status',r=>r.m.nw.data[0].lastTransactions[0].status=2],
 ['old retry missing',r=>delete r.m.records.oldRenewal.isInBillingRetryPeriod],
 ['old retry null',r=>r.m.records.oldRenewal.isInBillingRetryPeriod=null],
 ['new retry missing',r=>delete r.m.records.newRenewal.isInBillingRetryPeriod],
 ['new retry null',r=>r.m.records.newRenewal.isInBillingRetryPeriod=null],
 ['new retry true',r=>r.m.records.newRenewal.isInBillingRetryPeriod=true],
 ['new grace signed',r=>r.m.records.newRenewal.gracePeriodExpiresDate=START+10000],
 ['foreign status environment',r=>r.m.nw.environment='Production'],
 ['duplicate status',r=>r.m.nw.data[0].lastTransactions.push(r.m.nw.data[0].lastTransactions[0])],
 ['wrong anchor date',r=>{r.m.records['2004'].purchaseDate--;r.m.records['2004'].expiresDate--}],
 ['wrong chain date',r=>{r.m.records['2006'].purchaseDate--;r.m.records['2006'].expiresDate--}],
 ['wrong account',r=>r.m.records['2007'].appAccountToken='other'],
 ['revoked',r=>r.m.records['2007'].revocationDate=START],
 ['upgraded',r=>r.m.records['2007'].isUpgraded=true],
 ['multiseat',r=>r.m.records['2007'].multiSeatInfo={}],
 ['stale signature',r=>r.m.records['2007'].signedDate=START-60001],
 ['future signature',r=>r.m.records['2007'].signedDate=START+1],
 ['current disagreement',r=>r.m.records.newTx.transactionId='2999'],
 ['snapshot queue drift',r=>r.snapshots[1].notices.at(-1).attempts=1],
 ['snapshot timestamp microsecond drift',r=>r.snapshots[1].receipts.at(-1).recorded_at=r.snapshots[1].receipts.at(-1).recorded_at.replace('456Z','457Z')],
 ['late snapshot',r=>r.snapshots[1].checkedAt=START-1],
 ['malformed signed token',r=>r.m.nw.data[0].lastTransactions[0].signedRenewalInfo='not signed'],
 ['clock reversal',r=>{let n=0;r.args.clock=()=>START-(n++)}],
 ['deadline exceeded',r=>{let n=0;r.args.clock=()=>START+(n++>5?61000:0)}],
 ['verifier failure',r=>r.args.verifier.verifyAndDecodeRenewalInfo=()=>{throw new Error('credential should never be output')}],
 ['API failure',r=>r.args.apple.getTransactionInfo=()=>{throw new Error('raw reply')}],
];
for(const [name,edit] of cases)test(name,async()=>{const r=rig();edit(r);const a=await runPrivateReview(r.args);assert.equal(a.status,'HOLD');assert.equal(a.distribution_allowed,false);assert.equal(r.submissions.length,0);assert.deepEqual(Object.keys(a).sort(),['code','distribution_allowed','status']);});
test('unexpected operator response is unverified, never retried or called healthy',async()=>{const r=rig();r.args.submitDisposableProposal=async q=>{r.submissions.push(q);return {status:'unexpected'}};assert.equal((await runPrivateReview(r.args)).status,'DISPOSABLE_SUBMISSION_UNVERIFIED');assert.equal(r.submissions.length,1)});
test('operator transport failure has unknown submission result and no retry',async()=>{const r=rig();r.args.submitDisposableProposal=async q=>{r.submissions.push(q);throw Error('raw result')};assert.equal((await runPrivateReview(r.args)).status,'DISPOSABLE_SUBMISSION_UNVERIFIED');assert.equal(r.submissions.length,1)});
