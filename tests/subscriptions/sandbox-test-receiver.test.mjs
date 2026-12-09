import { readFileSync } from 'node:fs';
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
