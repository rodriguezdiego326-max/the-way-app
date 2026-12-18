import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
async function load(name){
 const b=await build({entryPoints:[fileURLToPath(new URL('./'+name+'.ts',import.meta.url))],bundle:true,write:false,format:'esm',platform:'node'});
 return import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
}
const {makeProductionNotificationHandler:make}=await load('production-notification-http');
const {runProductionReconciliation:run}=await load('production-reconciliation-coordinator');
const now=Date.now(),id='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf7',lease='bb60bd46-25f0-4baa-abe0-bbd09ffb2bf8',bundle='com.rfgforge.solapath',appAppleId=6803636196;
const n={version:'2.0',notificationUUID:id,notificationType:'TEST',signedDate:now,data:{bundleId:bundle,environment:'Production',appAppleId}};
const req=(body={signedPayload:'fixture.outer.signature'})=>new Request('https://example.invalid',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
test('production ingress rejects disabled, malformed and wrong-environment messages before storage',async()=>{
 let writes=0;
 const deps={enabled:async()=>false,verifier:()=>({verifyAndDecodeNotification:async()=>n}),record:async()=>{writes++;return 'stored'},now:()=>now};
 assert.equal((await make(deps)(req())).status,503);
 deps.enabled=async()=>true;
 assert.equal((await make(deps)(req({signedPayload:'bad'}))).status,400);
 deps.verifier=()=>({verifyAndDecodeNotification:async()=>({...n,data:{...n.data,environment:'Sandbox'}})});
 assert.equal((await make(deps)(req())).status,400);assert.equal(writes,0);
});
test('verified notification acknowledges only durable storage; unknown verification error remains retryable',async()=>{
 let record;
 const deps={enabled:async()=>true,verifier:()=>({verifyAndDecodeNotification:async()=>n}),record:async e=>{record=e;return 'stored'},now:()=>now};
 assert.equal((await make(deps)(req())).status,200);assert.equal(record.environment,'Production');assert.equal(record.kind,'test');
 deps.record=async()=> 'unknown';assert.equal((await make(deps)(req())).status,503);
 deps.verifier=()=>({verifyAndDecodeNotification:async()=>{throw Error('OCSP unavailable')}});
 assert.equal((await make(deps)(req())).status,503);
});
function worker({enabled=true,owner=null,statusError=false}={}){
 const calls=[],jobs=[{environment:'Production',notificationId:id,originalTransactionId:'1001',leaseToken:lease}];
 const deps={enabled:async()=>enabled,apple:()=>({environment:'Production',appAppleId,getAllSubscriptionStatuses:async()=>{calls.push('apple');if(statusError)throw Error('offline');return {}}}),
 notifications:{claim:async()=>{calls.push('claim');return jobs.shift()??null},owner:async()=>owner,commit:async()=>assert.fail('must not write'),fail:async(_j,r)=>{calls.push(r);return true}},
 refresh:{claim:async()=>null},enqueue:async()=>{calls.push('enqueue');return 0}};
 return {calls,deps};
}
test('coordinator never calls Apple when disabled, or claims ownership from notification',async()=>{
 const f=worker({enabled:false});assert.equal((await run(f.deps)).status,'disabled');assert.deepEqual(f.calls,[]);
 const g=worker();assert.equal((await run(g.deps)).status,'drained');assert.deepEqual(g.calls,['claim','unbound','claim','enqueue']);
});
test('Apple service failure stops reconciliation before refresh batch',async()=>{
 const f=worker({owner:id,statusError:true});
 assert.equal((await run(f.deps)).status,'retry');assert.deepEqual(f.calls,['claim','apple','retry']);
});

const {releaseEnabled}=await load('release-host/deployment-gate');
const project='https://abcdefghijklmnopqrst.supabase.co';
const env={billingEnabled:'true',releaseApproved:'true',projectUrl:project,expectedProjectUrl:project};
test('hosted billing requires explicit approval, exact project and database switch',async()=>{
 assert.equal(await releaseEnabled(env,async()=>true),true);
 for(const row of [{...env,billingEnabled:undefined},{...env,releaseApproved:undefined},{...env,releaseApproved:'TRUE'},{...env,expectedProjectUrl:undefined},{...env,expectedProjectUrl:'https://bcdefghijklmnopqrstu.supabase.co'},{...env,projectUrl:'http://abcdefghijklmnopqrst.supabase.co'},{...env,projectUrl:project+'/rest/v1'},{...env,projectUrl:project+'?x=1'},{...env,projectUrl:'https://abcdefghijklmnopqrst.supabase.co.evil.test'}])assert.equal(await releaseEnabled(row,async()=>assert.fail('must not query mismatched target')),false);
 for(const result of [false,null,'true',{}])assert.equal(await releaseEnabled(env,async()=>result),false);
 assert.equal(await releaseEnabled(env,async()=>{throw Error('database unavailable')}),false);
});

test('unbound notices count toward the batch limit without blocking refresh or hiding its errors',async()=>{
 for(const outage of [false,true]){
  const {calls,deps}=worker();
  let claims=0;
  deps.notifications.claim=async()=>{
   claims++;
   return {environment:'Production',notificationId:id.slice(0,-1)+claims,originalTransactionId:String(1000+claims),leaseToken:lease};
  };
  deps.refresh.claim=async()=>{calls.push('refresh');if(outage)throw Error('fixture outage');return null};
  assert.deepEqual(await run(deps),{status:outage?'queue_unavailable':'batch_limit',notificationCommitted:0,refreshCommitted:0});
  assert.equal(claims,5);
  assert.deepEqual(calls,[...Array(5).fill('unbound'),'enqueue','refresh']);
 }
});
