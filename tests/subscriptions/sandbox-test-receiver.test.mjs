import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { PGlite } from '@electric-sql/pglite';
import { SignedDataVerifier, Environment } from '@apple/app-store-server-library';
async function load(path){
 const source=readFileSync(new URL(path,import.meta.url),'utf8');
 const {outputText}=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}});
 return import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64'));
}
const {makeSandboxTestReceiver:make}=await load('./sandbox-test-receiver.ts');
const {makeLifecycleForwarder}=await load('./hosted-sandbox/forward-lifecycle.ts');
const {appleRootG3}=await load('../../supabase/functions/apple-subscription-sandbox/appleRoot.ts');
const db=new PGlite();
await db.exec('create role anon;create role authenticated;create role service_role;');
await db.exec(readFileSync(new URL('./sandbox-test-receipts.sql',import.meta.url),'utf8'));
after(()=>db.close());
const now=Date.now(), id='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7';
const data={bundleId:'com.rfgforge.solapath',environment:'Sandbox'};
const envelope={version:'2.0',notificationType:'TEST',notificationUUID:id,signedDate:now,data};
const req=(payload='abc.def.ghi',options={})=>new Request('https://example.invalid',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({signedPayload:payload}),...options});
async function rpc(role,r){
 await db.exec('set role '+role);
 try{return (await db.query('select sandbox_notification_candidate.record_test($1,$2,$3) result',[r.notificationId,r.payloadHash,r.signedAt])).rows[0].result;}
 finally{await db.exec('reset role');}
}
const makeFixture=(patch={},record=async r=>rpc('service_role',r))=>make({verify:async()=>({...envelope,...patch}),record,now:()=>now});
test('HTTP rejects unsupported method, content type and oversized streaming body before verification',async()=>{
 const h=make({verify:async()=>assert.fail('verification must not run'),record:async()=>assert.fail('write must not run'),now:()=>now});
 assert.equal((await h(new Request('https://example.invalid'))).status,405);
 assert.equal((await h(req('a.b.c',{headers:{'content-type':'text/plain'}}))).status,415);
 assert.equal((await h(req('a.b.c',{body:'x'.repeat(65537)}))).status,413);
 assert.equal((await h(req('bad'))).status,400);
 assert.equal((await h(req('a.b.c',{body:'{'}))).status,400);
});
test('valid TEST receipt is durable, exact duplicate succeeds and conflicting payload fails',async()=>{
 const h=makeFixture();
 assert.equal((await h(req())).status,200);
 assert.equal((await h(req())).status,200);
 assert.equal((await h(req('abc.def.different'))).status,503);
 assert.equal((await db.query('select count(*)::int n from sandbox_notification_candidate.receipts')).rows[0].n,1);
});
test('sandbox lifecycle reaches Staging V2 only after both Apple signatures and acknowledges a durable response',async()=>{
 const tx='signed.transaction.proof';
 const calls=[];
 const approved={environment:'Sandbox',bundleId:data.bundleId,type:'Auto-Renewable Subscription',
  inAppOwnershipType:'PURCHASED',productId:data.bundleId+'.plus.monthly'};
 for(const status of [200,400,503]){
  const h=make({now:()=>now,
   verify:async()=>({...envelope,notificationType:'DID_RENEW',data:{...data,signedTransactionInfo:tx}}),
   record:async()=>assert.fail('must preserve TEST-only local writes'),
   forwardLifecycle:makeLifecycleForwarder(async jws=>{assert.equal(jws,tx);return approved;},
    async (url,options)=>{calls.push([url,options]);return new Response(null,{status});}),
  });
  assert.equal((await h(req())).status,status===200?200:503);
 }
 assert.equal(calls.length,3);
 for(const [url,options] of calls){
  assert.equal(url,'https://axlfbhiedcrefyffmfvs.supabase.co/functions/v1/apple-sandbox-lifecycle');
  assert.equal(options.redirect,'error');
  assert.deepEqual(options.headers,{'Content-Type':'application/json'});
  assert.deepEqual(JSON.parse(options.body),{signedPayload:'abc.def.ghi'});
 }
});
test('TEST, wrong app and environment, missing signatures and mixed nested proof never forward',async()=>{
 const tx='signed.transaction.proof';
 for(const [outer,status] of [
  [envelope,200],
  [{...envelope,notificationType:'EXPIRED',data:{...data,environment:'Production',signedTransactionInfo:tx}},400],
  [{...envelope,notificationType:'EXPIRED',data:{...data,bundleId:'wrong.app',signedTransactionInfo:tx}},400],
  [{...envelope,notificationType:'EXPIRED'},400],
 ]){
  const h=make({verify:async()=>outer,record:async()=> 'stored',now:()=>now,
   forwardLifecycle:async()=>assert.fail('must not forward')});
  assert.equal((await h(req())).status,status);
 }
 for(const transaction of [
  {environment:'Production',bundleId:data.bundleId},
  {environment:'Sandbox',bundleId:'wrong.app'},
  {environment:'Sandbox',bundleId:data.bundleId,type:'Consumable'},
 ]){
  const forward=makeLifecycleForwarder(async()=>transaction,async()=>assert.fail('must not send'));
  assert.equal(await forward('abc.def.ghi',tx),'unsupported');
 }
 const forward=makeLifecycleForwarder(async()=>{throw Error('bad signature');},async()=>assert.fail('must not send'));
 assert.equal(await forward('abc.def.ghi',tx),'unavailable');
});
test('wrong environment, app, event or unsupported signed metadata cannot write',async()=>{
 for(const patch of [{data:{...data,environment:'Production'}},{data:{...data,bundleId:'other'}},{data:{...data,appAppleId:1}},{notificationType:'DID_RENEW'},{data:undefined},{data:{...data,signedTransactionInfo:'a.b.c'}},{signedDate:now+60001},{notificationUUID:'bad'},{version:'1.0'}]){
  assert.equal((await makeFixture(patch,async()=>assert.fail('write must not run'))(req())).status,400);
 }
});
test('actual Apple verifier rejects forged notification before persistence',async()=>{
 const v=new SignedDataVerifier([Buffer.from(appleRootG3,'base64')],true,Environment.SANDBOX,data.bundleId);
 const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
 const forged=enc({alg:'ES256',x5c:[]})+'.'+enc(envelope)+'.'+Buffer.alloc(64).toString('base64url');
 const h=make({verify:j=>v.verifyAndDecodeNotification(j),record:async()=>assert.fail('write must not run'),now:()=>now});
 assert.equal((await h(req(forged))).status,400);
});
test('failed or ambiguous persistence never receives success',async()=>{
 for(const outcome of ['unknown','conflict'])assert.equal((await makeFixture({},async()=>outcome)(req())).status,503);
 assert.equal((await makeFixture({},async()=>{throw Error('db unavailable')})(req())).status,503);
});
test('private receipt storage is inaccessible to clients and service role cannot read table',async()=>{
 for(const role of ['anon','authenticated']){
  await assert.rejects(rpc(role,{notificationId:id,payloadHash:'a'.repeat(64),signedAt:new Date(now).toISOString()}),/permission denied/);
 }
 for(const role of ['anon','authenticated','service_role']){
  await db.exec('set role '+role);
  try{await assert.rejects(db.query('select * from sandbox_notification_candidate.receipts'),/permission denied/);}
  finally{await db.exec('reset role');}
 }
});

test('diagnostics identify each verified rejection without logging payload fields',async()=>{
 const cases=[
  [{version:'1.0'},'unsupported_version'],[{notificationType:'DID_RENEW'},'unsupported_notification_type'],
  [{notificationUUID:'private-invalid-id'},'invalid_notification_id'],[{signedDate:now+60001},'invalid_signed_date'],
  [{data:null},'missing_data'],[{data:{...data,bundleId:'private-other-app'}},'bundle_id_mismatch'],
  [{data:{...data,environment:'Production'}},'environment_mismatch'],
  [{data:{...data,appAppleId:0}},'app_apple_id_mismatch','zero'],
  [{data:{...data,appAppleId:'private-identifier'}},'app_apple_id_mismatch','unexpected'],
  [{data:{...data,signedTransactionInfo:'private-transaction'}},'unsupported_signed_metadata'],
  [{data:{...data,signedRenewalInfo:'private-renewal'}},'unsupported_signed_metadata'],
 ];
 for(const [patch,reason,appAppleIdState] of cases){
  const logs=[];
  const h=make({verify:async()=>({...envelope,...patch}),record:async()=>assert.fail('must not persist'),now:()=>now,log:e=>logs.push(e)});
  const response=await h(req());
  assert.equal(response.status,400);assert.equal(await response.text(),'');
  assert.deepEqual(logs,[{event:'apple_sandbox_test_receiver',revision:'diagnostic-v2',reason,httpStatus:400,verified:true,
   payloadHash:createHash('sha256').update('abc.def.ghi').digest('hex'),...(appAppleIdState?{appAppleIdState}:{})}]);
  assert.doesNotMatch(JSON.stringify(logs),/private-|abc\.def\.ghi/);
 }
});
test('verifier diagnostics allow only pinned status names and never exception detail',async()=>{
 const statuses={1:'VERIFICATION_FAILURE',2:'RETRYABLE_VERIFICATION_FAILURE',3:'INVALID_APP_IDENTIFIER',4:'INVALID_ENVIRONMENT',5:'INVALID_CHAIN_LENGTH',6:'INVALID_CERTIFICATE',7:'FAILURE'};
 for(const status of [1,2,3,4,5,6,7,0,999,'private-status']){
  const logs=[];
  const h=make({verify:async()=>{throw {status,message:'private-error',stack:'private-stack',cause:'private-cause'};},
   record:async()=>assert.fail('must not persist'),now:()=>now,log:e=>logs.push(e)});
  assert.equal((await h(req())).status,400);assert.equal(logs.length,1);
  assert.equal(logs[0].verified,false);assert.equal(logs[0].reason,'verification_failed');
  assert.equal(logs[0].verificationStatus,statuses[status]??'UNKNOWN');
  assert.doesNotMatch(JSON.stringify(logs),/private-/);
 }
});
test('malformed input logs remain bounded and do not run verification',async()=>{
 const logs=[];
 const h=make({verify:async()=>assert.fail('must not verify'),record:async()=>assert.fail('must not persist'),now:()=>now,log:e=>logs.push(e)});
 for(const [request,reason,status] of [
  [new Request('https://example.invalid'),'method_not_allowed',405],
  [req('a.b.c',{headers:{'content-type':'private-type'}}),'unsupported_content_type',415],
  [req('a.b.c',{body:null}),'missing_body',400],
  [req('a.b.c',{body:'x'.repeat(65537)}),'body_too_large',413],
  [req('a.b.c',{headers:{'content-type':'application/json','content-length':'65537'}}),'body_too_large',413],
  [req('a.b.c',{body:new Uint8Array([0xff])}),'invalid_body',400],
  [req('a.b.c',{body:'private-json'}),'invalid_json',400],
  [req('private-jws'),'invalid_signed_payload',400],
 ]){
  logs.length=0;assert.equal((await h(request)).status,status);
  assert.deepEqual(logs,[{event:'apple_sandbox_test_receiver',revision:'diagnostic-v2',reason,httpStatus:status,verified:false}]);
 }
});
test('logging failure cannot change rejection or durable acknowledgement',async()=>{
 for(const [outcome,status] of [['stored',200],['already_stored',200],['conflict',503],['unknown',503]]){
  const h=make({verify:async()=>envelope,record:async()=>outcome,now:()=>now,log:()=>{throw Error('private-logger');}});
  assert.equal((await h(req())).status,status);
  assert.equal((await h(req('invalid'))).status,400);
 }
});
test('success logs distinguish stored and identical duplicates from persistence failures',async()=>{
 for(const [outcome,reason,status] of [['stored','receipt_stored',200],['already_stored','receipt_duplicate',200],['conflict','receipt_conflict',503],['unknown','persistence_unavailable',503]]){
  const logs=[];
  const h=make({verify:async()=>envelope,record:async()=>outcome,now:()=>now,log:e=>logs.push(e)});
  assert.equal((await h(req())).status,status);assert.equal(logs.length,1);assert.equal(logs[0].reason,reason);
  assert.equal(logs[0].verified,true);assert.equal(logs[0].httpStatus,status);
 }
});
