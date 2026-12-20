import {test} from 'node:test';
import assert from 'node:assert/strict';
import {qualifySnapshot,qualifyProofs,project,product,bundle} from './qualify-history.mjs';
const I=1800000, base=1797790000000, now=base+7*I+1000;
const acct='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', original='811';
const receipt=(n,invalidated=false)=>({transaction:String(100+n),original,account:acct,product,purchase:base+n*I,expiry:base+(n+1)*I,signed:base+n*I,invalidated});
const notice=n=>({notification:'bbbbbbbb-bbbb-bbbb-bbbb-'+String(n).padStart(12,'0'),transaction:String(100+n),original,environment:'Sandbox',signed:base+n*I-50000,type:'DID_RENEW',kind:'reconcile',phase:null});
function fixture(){return {project,fixtureCount:1,fixtureMarked:true,account:acct,release:false,binding:false,enforcement:false,grace:false,windows:0,crossAccountSeries:0,checkedAt:now,
receipts:[receipt(0),receipt(2),receipt(5),receipt(7)],notices:[1,3,4,6,7].map(notice)};}
const payload=n=>({environment:'Sandbox',bundleId:bundle,type:'Auto-Renewable Subscription',inAppOwnershipType:'PURCHASED',transactionReason:'RENEWAL',transactionId:String(100+n),originalTransactionId:original,appAccountToken:acct,productId:product,purchaseDate:base+n*I,expiresDate:base+(n+1)*I,signedDate:base+n*I+10});
function deps(overrides={},calls=[]){return {now:()=>now,recheckSnapshot:async()=>fixture(),getTransactionInfo:async id=>{calls.push(['get',id]);return {signedTransactionInfo:'synthetic.payload.'+id};},verifyTransaction:async jws=>{calls.push(['verify',jws]);return {...payload(Number(jws.split('.').at(-1))-100),...overrides};}};}
test('four single/multi-slot ordinary gaps matched exactly, current excluded',()=>{assert.deepEqual(qualifySnapshot(fixture(),now).map(t=>t.transaction),['101','103','104','106']);});
for(const [label,edit] of Object.entries({
  'wrong project':s=>s.project='production','release on':s=>s.release=true,'binding on':s=>s.binding=true,
  'enforcement on':s=>s.enforcement=true,'grace on':s=>s.grace=true,'checkout window':s=>s.windows=1,
  'wrong fixture count':s=>s.fixtureCount=2,'not marked':s=>s.fixtureMarked=false,'cross account':s=>s.crossAccountSeries=1,
  'missing isolated flag':s=>delete s.binding,'stale snapshot':s=>s.checkedAt-=61000,'future snapshot':s=>s.checkedAt+=1,
  'wrong account':s=>s.receipts[0].account='cccccccc-cccc-cccc-cccc-cccccccccccc',
  'wrong product':s=>s.receipts[0].product='plus','wrong original':s=>s.receipts[0].original='912',
  'duplicate receipt':s=>s.receipts.push(s.receipts[0]),'overlap':s=>s.receipts[1].purchase-=I+1,
  'invalidated current':s=>s.receipts.at(-1).invalidated=true,'refunded boundary':s=>s.receipts[1].invalidated=true,
  'unexplained gap':s=>s.notices.shift(),'ambiguous slot':s=>s.notices[1].signed=s.notices[0].signed,
  'retry':s=>s.notices[0].phase='recovery','new purchase':s=>s.notices[0].type='SUBSCRIBED',
  'duplicate event':s=>s.notices.push({...s.notices[0],notification:'bbbbbbbb-bbbb-bbbb-bbbb-000000000099'}),
  'extra revocation':s=>s.notices.push({...s.notices[0],type:'REFUND',notification:'bbbbbbbb-bbbb-bbbb-bbbb-000000000099'}),
  'wrong notice env':s=>s.notices[0].environment='Production',
  'out of window':s=>s.notices[0].signed-=90001,
  'expiration signal on latest':s=>s.notices.push({...s.notices.at(-1),type:'EXPIRED',notification:'bbbbbbbb-bbbb-bbbb-bbbb-000000000099'}),
  'missing notice phase':s=>delete s.notices[0].phase,
  'malformed id':s=>s.notices[0].transaction='../../unsafe',
})){test('denies '+label,async()=>{const s=fixture();edit(s);const calls=[];await assert.rejects(qualifyProofs(s,deps({},calls)));assert.equal(calls.length,0);});}
test('verified proof result only contains dates and digests, exact server calls in time order',async()=>{const calls=[];const r=await qualifyProofs(fixture(),deps({},calls));assert.equal(r.status,'history_only_verified');assert.equal(r.count,4);assert.deepEqual(calls.filter(x=>x[0]==='get').map(x=>x[1]),['101','103','104','106']);for(const e of r.evidence){assert.deepEqual(Object.keys(e),['purchase','expiry','proofSha256']);assert.match(e.proofSha256,/^[0-9a-f]{64}$/);}assert(!JSON.stringify(r).includes(acct));assert(!JSON.stringify(r).includes('synthetic.payload'));});
for(const [key,value] of Object.entries({environment:'Production',bundleId:'other',type:'Consumable',inAppOwnershipType:'FAMILY_SHARED',transactionReason:'PURCHASE',transactionId:'4001',originalTransactionId:'999',appAccountToken:'other',productId:'other',purchaseDate:base,expiresDate:base+7*I,signedDate:base,revocationDate:1,revocationReason:0,isUpgraded:true,multiSeatInfo:{}})){
test('rejects verified proof with mismatched '+key,async()=>assert.rejects(qualifyProofs(fixture(),deps({[key]:value})),/apple_proof_mismatch/));}
test('fails closed if Apple verifier throws; no later requests and no proof in error',async()=>{const calls=[];const d=deps({},calls);d.verifyTransaction=async()=>{throw new Error('sensitive jws');};await assert.rejects(qualifyProofs(fixture(),d),{message:'apple_proof_unverified'});assert.equal(calls.length,1);});
test('rejects malformed JWS before verifier',async()=>{const d=deps();d.getTransactionInfo=async()=>({signedTransactionInfo:'bad'});d.verifyTransaction=async()=>assert.fail('must not call verifier');await assert.rejects(qualifyProofs(fixture(),d),/apple_proof_unverified/);});
test('rejects missing verifier',async()=>{const d=deps();delete d.verifyTransaction;await assert.rejects(qualifyProofs(fixture(),d),/verification_unavailable/);});

test('recheck fails closed when checkout opens during Apple calls',async()=>{const d=deps();d.recheckSnapshot=async()=>({...fixture(),windows:1});await assert.rejects(qualifyProofs(fixture(),d),/snapshot_scope/);});
test('recheck fails closed after another receipt is invalidated',async()=>{const d=deps();d.recheckSnapshot=async()=>{const s=fixture();s.receipts[0].signed++;return s;};await assert.rejects(qualifyProofs(fixture(),d),/snapshot_changed/);});
test('recheck error never exposes sensitive source error',async()=>{const d=deps();d.recheckSnapshot=async()=>{throw Error('private identity');};await assert.rejects(qualifyProofs(fixture(),d),/snapshot_recheck_unavailable/);});
test('reordering identical snapshot rows is safe',async()=>{const d=deps();d.recheckSnapshot=async()=>{const s=fixture();s.notices.reverse();s.receipts.reverse();return s;};assert.equal((await qualifyProofs(fixture(),d)).count,4);});

test('older sub-period gap without a notice does not invent a paid interval',()=>{const s=fixture();s.receipts.unshift({...receipt(0),transaction:'99',purchase:base-I-53000,expiry:base-53000,signed:base-I-53000});assert.equal(qualifySnapshot(s,now).length,4);});
test('short gap with an unpaired notice is not silently excluded',()=>{const s=fixture();s.receipts.unshift({...receipt(0),transaction:'99',purchase:base-I-53000,expiry:base-53000,signed:base-I-53000});s.notices.push({...notice(0),transaction:'98',signed:base-74000});assert.throws(()=>qualifySnapshot(s,now),/unexplained_short_gap/);});
test('four consecutive missing periods bounded by independent receipts',()=>{const s=fixture();s.receipts=[receipt(0),receipt(5),receipt(6),receipt(7)];s.notices=[1,2,3,4,5,6,7].map(notice);assert.deepEqual(qualifySnapshot(s,now).map(t=>t.transaction),['101','102','103','104']);});

test('trusted archive boundary receives full exact private batch only after final stable recheck',async()=>{
 const d=deps();let rechecked=false,called=0;d.recheckSnapshot=async()=>{rechecked=true;return fixture();};
 d.archiveVerified=async(s,rows)=>{assert(rechecked);called++;assert.deepEqual(s,fixture());assert.equal(rows.length,4);
  assert.deepEqual(rows.map(r=>r.transaction),['101','103','104','106']);
  for(const r of rows){assert.equal(r.account,acct);assert.equal(r.original,original);assert.equal(r.product,product);
    assert.match(r.notification,/^bbbbbbbb-/);assert.equal(r.signed,r.purchase+10);assert.match(r.proofSha256,/^[a-f0-9]{64}$/);
    assert(!JSON.stringify(r).includes('synthetic.payload'));}
 };
 const result=await qualifyProofs(fixture(),d);assert.equal(called,1);assert.equal(result.count,4);
 assert(!JSON.stringify(result).includes(acct));
});
test('archive boundary never receives partial accepted proof batch',async()=>{
 const d=deps();let calls=0;const original=d.verifyTransaction;d.verifyTransaction=async(s)=>{if(++calls===3)throw Error('test');return original(s);};
 d.archiveVerified=async()=>assert.fail('must not archive partial proof');
 await assert.rejects(qualifyProofs(fixture(),d),/apple_proof_unverified/);
});
test('archive boundary not called on stale final snapshot',async()=>{
 const d=deps();d.recheckSnapshot=async()=>{const s=fixture();s.receipts[0].signed++;return s;};
 d.archiveVerified=async()=>assert.fail('must not archive stale batch');
 await assert.rejects(qualifyProofs(fixture(),d),/snapshot_changed/);
});
test('archive callback failure is redacted; no apparent success',async()=>{
 const d=deps();d.archiveVerified=async()=>{throw Error('secret-identifier');};
 await assert.rejects(qualifyProofs(fixture(),d),{message:'archive_not_confirmed'});
});
test('nonfunction callback is rejected',async()=>{
 const d=deps();d.archiveVerified=true;await assert.rejects(qualifyProofs(fixture(),d),/archive_unavailable/);
});
