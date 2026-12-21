import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {PROJECT,BUNDLE,PRODUCT} from './handler.mjs';
import {makeNoticeHandler,NOTICE_ROUTE} from './notification-handler.mjs';
const run='44444444-4444-4444-8444-444444444444',owner='11111111-1111-4111-8111-111111111111',adult='22222222-2222-4222-8222-222222222222',id='33333333-3333-4333-8333-333333333333',cap='a'.repeat(43),digest=createHash('sha256').update(cap).digest('hex'),now=Date.parse('2026-12-21T18:00:00Z');
const notice={notificationUUID:id,notificationType:'DID_RENEW',signedDate:now-1000,data:{environment:'Sandbox',bundleId:BUNDLE,signedTransactionInfo:'a.b.c'}};
const tx={environment:'Sandbox',bundleId:BUNDLE,productId:PRODUCT,appAccountToken:owner,type:'Auto-Renewable Subscription',inAppOwnershipType:'PURCHASED',transactionId:'123',originalTransactionId:'122',purchaseDate:now-5000,expiresDate:now+10000,signedDate:now-1000};
function mock(over={}){let calls=[];const h=makeNoticeHandler({run,owner,capabilityDigest:digest,now:()=>now,allocate:async()=>{calls.push('allocate');return true;},verifyNotice:async()=>{calls.push('outer');return notice;},verifyTransaction:async()=>{calls.push('inner');return tx;},apply:async(r,i,t,s,p,d)=>{calls.push('apply');assert.equal(r,run);assert.equal(i,id);assert.equal(p.account,owner);assert.equal(d,createHash('sha256').update('x.y.z').digest('hex'));return 'recorded';},...over});
return {calls,send:({url=PROJECT+NOTICE_ROUTE+'/'+cap,headers={'content-type':'application/json'},body={signedPayload:'x.y.z'},method='POST'}={})=>h(new Request(url,{method,headers,...(method==='POST'?{body:JSON.stringify(body)}:{})}))};}
test('outer and nested verification before write',async()=>{const x=mock();assert.equal((await x.send()).status,200);assert.deepEqual(x.calls,['allocate','outer','inner','apply']);});
test('bad path capability denies before verifier/database',async()=>{const x=mock();assert.equal((await x.send({url:PROJECT+NOTICE_ROUTE+'/'+'b'.repeat(43)})).status,404);assert.deepEqual(x.calls,[]);});
test('foreign origin denied',async()=>{const x=mock();assert.equal((await x.send({headers:{origin:'https://example.com','content-type':'application/json'}})).status,404);assert.deepEqual(x.calls,[]);});
test('extra body fields denied',async()=>{const x=mock();assert.equal((await x.send({body:{signedPayload:'x.y.z',account:owner}})).status,400);assert.deepEqual(x.calls,[]);});
test('oversized envelope denied',async()=>{const x=mock();assert.equal((await x.send({body:{signedPayload:'x'.repeat(68000)+'.y.z'}})).status,400);assert.deepEqual(x.calls,[]);});
test('unallocated or closed scope denies verification',async()=>{const x=mock({allocate:async()=>false,verifyNotice:async()=>assert.fail()});assert.equal((await x.send()).status,403);});
for(const [name,patch] of Object.entries({wrongEnv:{data:{...notice.data,environment:'Production'}},wrongBundle:{data:{...notice.data,bundleId:'com.rfgforge.solapath'}},stale:{signedDate:now-7200001},unknownType:{notificationType:'REFUND_REVERSED'},wrongID:{notificationUUID:'invalid'},noNested:{data:{...notice.data,signedTransactionInfo:null}}})){
 test('outer rejection '+name,async()=>{const x=mock({verifyNotice:async()=>({...notice,...patch}),verifyTransaction:async()=>assert.fail(),apply:async()=>assert.fail()});assert.equal((await x.send()).status,409);});
}
for(const [name,patch] of Object.entries({wrongOwner:{appAccountToken:adult},production:{environment:'Production'},regularSKU:{productId:'com.rfgforge.solapath.family.monthly'},familySharing:{inAppOwnershipType:'FAMILY_SHARED'},revokedRenewal:{revocationDate:now}})){
 test('nested rejection '+name,async()=>{const x=mock({verifyTransaction:async()=>({...tx,...patch}),apply:async()=>assert.fail()});assert.equal((await x.send()).status,409);});
}
test('refund requires nested terminal evidence',async()=>{const x=mock({verifyNotice:async()=>({...notice,notificationType:'REFUND'}),apply:async()=>assert.fail()});assert.equal((await x.send()).status,409);});
test('verified refund passes terminal proof only',async()=>{const x=mock({verifyNotice:async()=>({...notice,notificationType:'REFUND'}),verifyTransaction:async()=>({...tx,revocationDate:now}),apply:async(r,i,t,s,p)=>{assert.equal(t,'REFUND');assert.equal(p.invalidated,true);return 'recorded';}});assert.equal((await x.send()).status,200);});
test('duplicate acknowledged without new entitlement',async()=>{const x=mock({apply:async()=>'duplicate'});assert.equal((await x.send()).status,200);});
test('closed during verification denied after recheck',async()=>{const x=mock({apply:async()=>'denied'});assert.equal((await x.send()).status,403);});
test('verification failure redacted',async()=>{const x=mock({verifyNotice:async()=>{throw Error('sensitive');}});const r=await x.send();assert.equal(r.status,503);assert.equal(await r.text(),'');});
