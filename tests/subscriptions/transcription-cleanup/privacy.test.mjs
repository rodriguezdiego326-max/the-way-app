import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const owner=id(1),peer=id(2),key=o=>`solapath.transcriptionCleanup.v1.${o}`;
function fixture(){
 const values=new Map(),storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 let current=owner,listener,unsubscribed=0;
 const session=()=>({user:{id:current},access_token:'fixture-'+current});
 class DataExportError extends Error{constructor(){super('data_export_unavailable');}}
 const api={auth:{getSession:async()=>({data:{session:session()}}),getUser:async()=>({data:{user:{id:current}}}),onAuthStateChange:fn=>{listener=fn;return{data:{subscription:{unsubscribe:()=>unsubscribed++}}};}}};
 const modules={'@/lib/supabase':{supabase:api},'@/lib/dataExport':{DataExportError}};
 const load=path=>{const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:n=>{assert.ok(modules[n],n);return modules[n];},localStorage:storage,AbortController,TextEncoder,Map,Set,Promise,JSON,console,setTimeout,clearTimeout,atob});return exports;};
 modules['./sameLogin']=load('src/lib/sameLogin.ts');
 const queue=load('src/lib/transcriptionCleanupQueue.ts');modules['@/lib/transcriptionCleanupQueue']=queue;modules['@/lib/transcriptionRecoveryJournal']=load('src/lib/transcriptionRecoveryJournal.ts');
 return {queue,recovery:modules['@/lib/transcriptionRecoveryJournal'],storage,values,load,exporter:load('src/lib/dataExportCleanup.ts'),switchTo:who=>{current=who;listener?.('SIGNED_IN',session());},get unsubscribed(){return unsubscribed;}};
}
test('export contains only original-account local IDs and preserves hosted manifest',async()=>{
 const f=fixture();f.queue.rememberTerminalCleanup(f.storage,owner,id(3));f.queue.rememberTerminalCleanup(f.storage,peer,id(4));
 const base={export_manifest:{schema_version:9,table_counts:{profiles:1}},profiles:[{id:owner}]};
 const result=await f.exporter.exportWithCleanupQueue(async()=>base,owner);
 assert.deepEqual(JSON.parse(JSON.stringify(result.local_device_data)),{schema_version:1,scope:'this_device_only',pending_completed_transcription_cleanup:[{job_id:id(3)}]});
 assert.equal(result.export_manifest,base.export_manifest);assert.equal(f.unsubscribed,1);assert.equal(f.values.size,2);
});
test('export rejects cancellation, account switching, corrupt state and extension collision without partial return',async()=>{
 for(const mode of ['cancel','switch','corrupt','collision']){
  const f=fixture(),controller=new AbortController();
  if(mode==='corrupt')f.storage.setItem(key(owner),'broken');
  await assert.rejects(f.exporter.exportWithCleanupQueue(async()=>{if(mode==='cancel')controller.abort();if(mode==='switch')f.switchTo(peer);return mode==='collision'?{local_device_data:{}}:{};},owner,controller.signal),/data_export_unavailable/);
  assert.equal(f.unsubscribed,1);if(mode==='corrupt')assert.equal(f.storage.getItem(key(owner)),'broken');
 }
});
test('confirmed closure clears only original queue, blocks late enqueue and stops drain continuation',async()=>{
 const f=fixture();for(const n of [3,4])f.queue.rememberTerminalCleanup(f.storage,owner,id(n));f.queue.rememberTerminalCleanup(f.storage,peer,id(5));
 let release,started;const gate=new Promise(r=>release=r),ready=new Promise(r=>started=r);let removals=0;
 const drain=f.queue.retryTerminalCleanup(f.storage,owner,async()=>owner,async()=>{removals++;started();await gate;});await ready;
 f.queue.clearClosedAccountCleanup(f.storage,owner);release();await assert.rejects(drain,/account changed/);
 assert.equal(removals,1);assert.equal(f.storage.getItem(key(owner)),null);assert.deepEqual(JSON.parse(f.storage.getItem(key(peer))),[id(5)]);
 assert.throws(()=>f.queue.rememberTerminalCleanup(f.storage,owner,id(6)),/closed/);
});
// Replay the durable record of an already confirmed server closure. No remote
// deletion is invoked, and a missing record never authorizes local deletion.
function resumedClosure(f,active){
 const source=ts.transpileModule(readFileSync('src/lib/productionEngine.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 let record=owner,completed=0;
 const modules={
  '@capacitor/core':{Capacitor:{getPlatform:()=> 'ios'}},
  '@/lib/secureStorage':{checkedSessionRead:fn=>fn(),closedAccountStorage:{read:async()=>record,complete:async id=>{assert.equal(id,owner);record=null;completed++;}}},
  '@/lib/transcriptionCleanupQueue':f.queue,'@/lib/transcriptionRecoveryJournal':f.recovery,
  '@/lib/sermonAccountErasure':{},'@/lib/dataExport':{},'./serviceDiagnostics':{},
  '@/lib/supabase':{supabase:{auth:{getSession:async()=>({data:{session:active?{user:{id:active},access_token:'fixture'}:null}})}}},
  './customerAppleSubscriptions':{forgetDeletedCheckoutReview:async id=>assert.equal(id,owner)}
 };
 const exports={};vm.runInNewContext(source,{exports,require:n=>{assert.ok(modules[n],n);return modules[n];},localStorage:f.storage,console});
 return {api:exports,get completed(){return completed}};
}
test('actual finishDeletedSession clears corrupted original queue after account switch and preserves peer',async()=>{
 const f=fixture();f.storage.setItem(key(owner),'corrupt');f.queue.rememberTerminalCleanup(f.storage,peer,id(4));
 const engine=resumedClosure(f,peer);
 assert.equal(await engine.api.finishDeletedSession(owner),'retry');
 assert.equal(f.storage.getItem(key(owner)),'corrupt');
 assert.equal(await engine.api.resumeDeletedSession(),'ready');assert.equal(engine.completed,1);
 assert.equal(f.storage.getItem(key(owner)),null);assert.deepEqual(JSON.parse(f.storage.getItem(key(peer))),[id(4)]);
});
test('confirmed closure reports local cleanup failure and retry succeeds without remote resubmission',async()=>{
 const f=fixture();f.queue.rememberTerminalCleanup(f.storage,owner,id(3));let fail=true;
 const original=f.storage.removeItem;f.storage.removeItem=k=>{if(fail)throw Error('storage unavailable');return original(k);};
 const engine=resumedClosure(f,null);
 assert.equal(await engine.api.resumeDeletedSession(),'retry');assert.notEqual(f.storage.getItem(key(owner)),null);
 assert.equal(engine.completed,0);fail=false;
 assert.equal(await engine.api.resumeDeletedSession(),'ready');assert.equal(engine.completed,1);assert.equal(f.storage.getItem(key(owner)),null);
});

test('recovery export exposes only exact original-owner IDs and pending index; confirmed closure clears that owner',async()=>{
 const f=fixture();f.recovery.rememberRecovery(f.storage,owner,id(5),id(6));f.recovery.setPendingDispatch(f.storage,owner,id(6),1);
 f.recovery.rememberRecovery(f.storage,peer,id(7),id(8));
 const result=await f.exporter.exportWithCleanupQueue(async()=>({}),owner);
 assert.deepEqual(JSON.parse(JSON.stringify(result.local_device_data.pending_transcription_recovery)),[{recording_id:id(5),job_id:id(6),pending_part:1}]);
 f.recovery.clearClosedRecovery(f.storage,owner);
 assert.equal(f.recovery.listRecovery(f.storage,owner).length,0);assert.equal(f.recovery.listRecovery(f.storage,peer).length,1);
 assert.throws(()=>f.recovery.rememberRecovery(f.storage,owner,id(9),id(10)),/closed/);
});
