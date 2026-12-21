import test from 'node:test';
import assert from 'node:assert/strict';
import {PROJECT,ROUTE,BUNDLE,PRODUCT,scopedSandbox} from './handler.mjs';
const owner='11111111-1111-4111-8111-111111111111',adult='22222222-2222-4222-8222-222222222222',session='33333333-3333-4333-8333-333333333333',run='44444444-4444-4444-8444-444444444444',now=Date.parse('2026-12-21T18:00:00Z');
const iso=t=>new Date(t).toISOString(),actionStatus={status:'available',authorize_claim:'available',begin_checkout:'checkout_leased',claim:'recorded',invite:'invited',accept:'accepted',revoke:'revoked'};
const diag=(action,over={})=>({status:actionStatus[action],environment:'Sandbox',bundleId:BUNDLE,productId:PRODUCT,grantsAccess:false,sandboxPlan:'free',sandboxFeatureTier:'free',testSeat:'none',checkoutEnabled:action==='status',checkoutAuthorized:action==='begin_checkout',expiresAt:null,evaluatedAt:iso(now),transactionId:action==='claim'?'123':null,runId:run,accountId:owner,scopeExpiresAt:iso(now+60000),checkoutClosesAt:['status','begin_checkout'].includes(action)?iso(now+30000):null,...over});
const receipt={environment:'Sandbox',bundleId:BUNDLE,productId:PRODUCT,appAccountToken:owner,type:'Auto-Renewable Subscription',inAppOwnershipType:'PURCHASED',transactionId:'123',originalTransactionId:'123',purchaseDate:now-5000,expiresDate:now+10000,signedDate:now-1000};
function server(opts={}){const calls=[];const handler=scopedSandbox({run,now:()=>now,authenticate:async()=>({account:owner,session}),verify:async()=>{calls.push('verify');return receipt;},dispatch:async(r,a,op,p)=>{calls.push(op);return diag(op);},...opts});return {calls,send:(body,{url=PROJECT+ROUTE,method='POST',headers={authorization:'Bearer a.b.c','content-type':'application/json'}}={})=>handler(new Request(url,{method,headers,...(method==='POST'?{body:JSON.stringify(body)}:{})}))};}
const claim={action:'claim',signedTransaction:'x.y.z'};
test('status remains diagnostic only',async()=>{const s=server();const r=await s.send({action:'status'});assert.equal(r.status,200);assert.equal((await r.json()).grantsAccess,false);assert.deepEqual(s.calls,['status']);});
test('claim preauthorizes then verifies then dispatches',async()=>{const s=server();const r=await s.send(claim);assert.equal(r.status,200);assert.deepEqual(s.calls,['authorize_claim','verify','claim']);});
for(const [name,patch] of Object.entries({production:{environment:'Production'},wrongBundle:{bundleId:'com.rfgforge.solapath'},wrongProduct:{productId:'other'},wrongOwner:{appAccountToken:adult},familyShared:{inAppOwnershipType:'FAMILY_SHARED'},multiseat:{multiSeatInfo:{}},wrongType:{type:'Consumable'},badID:{transactionId:'bad'},futurePurchase:{purchaseDate:now+100},pastExpiry:{expiresDate:now-6000},earlySign:{signedDate:now-6000}})){
 test('reject '+name,async()=>{const s=server({verify:async()=>({...receipt,...patch})});assert.equal((await s.send(claim)).status,409);assert.deepEqual(s.calls,['authorize_claim']);});
}
test('denied scope cannot access verifier',async()=>{const s=server({dispatch:async()=>({status:'denied'}),verify:async()=>assert.fail()});assert.equal((await s.send(claim)).status,403);});
test('recheck denies scope closed during verification',async()=>{const s=server({dispatch:async(r,a,op)=>op==='authorize_claim'?diag(op):{status:'denied'}});assert.equal((await s.send(claim)).status,403);});
test('forged identity field refused',async()=>{const s=server();assert.equal((await s.send({...claim,account:adult})).status,400);assert.deepEqual(s.calls,[]);});
test('bad authentication rejected',async()=>{const s=server({authenticate:async()=>null});assert.equal((await s.send(claim)).status,401);assert.deepEqual(s.calls,[]);});
test('no auth header denied',async()=>{const s=server();assert.equal((await s.send(claim,{headers:{'content-type':'application/json'}})).status,401);});
test('oversized proof refused before verifier',async()=>{const s=server();assert.equal((await s.send({...claim,signedTransaction:'x'.repeat(68000)+'.y.z'})).status,400);assert.deepEqual(s.calls,[]);});
test('foreign origin denied',async()=>{const s=server();assert.equal((await s.send(claim,{headers:{origin:'https://example.com'}})).status,403);});
test('query and GET denied',async()=>{const s=server();assert.equal((await s.send(claim,{url:PROJECT+ROUTE+'?run=x'})).status,403);assert.equal((await s.send(claim,{method:'GET'})).status,405);});
test('grantsAccess true response rejected',async()=>{const s=server({dispatch:async(r,a,op)=>diag(op,{grantsAccess:true})});assert.equal((await s.send({action:'status'})).status,503);});
test('claim response wrong ID rejected',async()=>{const s=server({dispatch:async(r,a,op)=>diag(op,op==='claim'?{transactionId:'456'}:{})});assert.equal((await s.send(claim)).status,503);});
test('verifier failure redacted',async()=>{const s=server({verify:async()=>{throw Error('secret');}});const r=await s.send(claim);assert.equal(r.status,503);assert.deepEqual(await r.json(),{status:'unavailable',grantsAccess:false});});

for(const [name,patch] of Object.entries({wrongRun:{runId:session},wrongActor:{accountId:adult},expiredScope:{scopeExpiresAt:iso(now-1)},longScope:{scopeExpiresAt:iso(now+7200001)},expiredLease:{checkoutClosesAt:iso(now-1)},lateLease:{scopeExpiresAt:iso(now+700000),checkoutClosesAt:iso(now+600001)},leasePastScope:{checkoutClosesAt:iso(now+60001)},missingLease:{checkoutClosesAt:null}})){
 test('native binding refuses '+name,async()=>{const s=server({dispatch:async(r,a,op)=>diag(op,patch)});assert.equal((await s.send({action:'begin_checkout'})).status,503);});
}
test('no checkout without bound deadline even status',async()=>{const s=server({dispatch:async(r,a,op)=>diag(op,{checkoutClosesAt:null})});assert.equal((await s.send({action:'status'})).status,503);});
test('nonlease unexpected deadline denied',async()=>{const s=server({dispatch:async(r,a,op)=>diag(op,{checkoutClosesAt:iso(now+30000)})});assert.equal((await s.send({action:'invite'})).status,503);});
