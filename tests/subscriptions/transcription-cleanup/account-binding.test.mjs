import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import ts from 'typescript';
const source=ts.transpileModule(readFileSync('src/lib/sermonTranscription.ts','utf8').replaceAll('import.meta.env','({})'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function fixture({replaced=false,closeError=false,partError=false,localError=false,cloudError=false,queueError=false,upload,save}={}){
 let account='A';let switchDuringPrepare=false;let cancelFails=false;let cancelReply={settled:true};
 const calls={events:[],prepares:0,queued:0,state:0,deletes:0,uploads:0,cloud:[],localCleanup:0,localSave:0,functions:0};
 const query=table=>{const q={eq:()=>q,then:resolve=>{calls.events.push("delete");return Promise.resolve(resolve({error:(closeError||(partError&&table==='sermon_transcript_parts'))?{message:"offline"}:null}));}};return q;};
 const supabase={auth:{getSession:async()=>({data:{session:account?{user:{id:account},access_token:'synthetic'}:null}})},storage:{from:()=>({})},from:table=>({update:()=>{
   const filters={};
   const q={eq:(k,v)=>{filters[k]=v;return q;},in:()=>q,select:()=>q,single:async()=>{
     calls.events.push(filters);
     return {data:replaced?null:{current_job_id:filters.current_job_id},error:null};
   }};
   return q;
 },upsert:async()=>{calls.state++;return{error:null};},delete:()=>{calls.deletes++;return query(table);}}),functions:{invoke:async()=>{calls.functions++;return{data:{partIndex:0,text:'Synthetic transcript'},error:null};}}};
 const native={cancelTranscriptionUploads:async()=>{if(cancelFails)throw Error("native cancellation failed");return cancelReply;},cleanupTranscriptionParts:async()=>{calls.localCleanup++;if(localError)throw Error('local offline');},prepareTranscriptionParts:async()=>{calls.prepares++;if(switchDuringPrepare)account='B';return{token:'synthetic-local-token',parts:[{}]};},uploadTranscriptionPart:async()=>{calls.uploads++;return upload ? upload() : {success:true};}};
 const exports={};const require=name=>{
  if(name==='@/lib/transcriptionCleanupRetry')return{removeCloudAudio:async(user,job)=>{calls.events.push("cloud");calls.cloud.push({user,job});if(cloudError)throw Error('cloud offline');},queueTerminalAudioCleanup:()=>{calls.queued++;if(queueError)throw Error('local quota');},retryTerminalAudioCleanup:async user=>{calls.events.push("cloud");calls.cloud.push({user});}};
  if(name==='@/lib/supabase')return{supabase};
  if(name==='@/lib/sermonRecorderNative')return{sermonRecorderNative:native};
  if(name==='@/lib/sermonRecordingStore')return{saveSermonTranscript:async()=>{calls.localSave++;await save?.();},deleteSermonTranscript:async()=>{}};
  throw Error(name);
 };
 vm.runInNewContext(source,{exports,require,crypto:{randomUUID},console:{warn:()=>{}},Error,Response,setTimeout});
 const job=exports.createTranscriptionJob('recording');
 return{job,calls,setCleanupFaults:(v={})=>{closeError=!!v.closeError;partError=!!v.partError;localError=!!v.localError;cloudError=!!v.cloudError;queueError=!!v.queueError;},cancelReply:v=>{cancelReply=v;},failCancel:()=>{cancelFails=true;},account:v=>{account=v;},switchOnPrepare:()=>{switchDuringPrepare=true;},run:()=>exports.runTranscriptionJob(job,'synthetic.m4a',()=>{}),cancel:()=>exports.cancelTranscriptionJob(job),discard:(id,owner)=>exports.discardServerTranscript(id,owner)};
}
test('retry under a different account cannot rebind or touch remote state',async()=>{const f=fixture();f.job.ownerId='A';f.account('B');await assert.rejects(f.run(),/sign in again/);assert.equal(f.job.ownerId,'A');assert.equal(f.calls.state,0);assert.equal(f.calls.uploads,0);assert.equal(f.calls.deletes,0);assert.equal(f.calls.cloud.length,0);});
test('cancel after account switch or sign-out cleans local parts without touching cloud or server rows',async()=>{for(const account of ['B',null]){const f=fixture();f.job.ownerId='A';f.job.token='synthetic-local-token';f.account(account);await f.cancel();assert.equal(f.calls.localCleanup,1);assert.equal(f.calls.cloud.length,0);assert.equal(f.calls.deletes,0);}});
test('account switch during native preparation stops before upload and failure-state writes',async()=>{const f=fixture();f.switchOnPrepare();await assert.rejects(f.run(),/sign in again/);assert.equal(f.job.ownerId,'A');assert.equal(f.calls.state,1);assert.equal(f.calls.uploads,0);assert.equal(f.calls.functions,0);assert.equal(f.calls.localSave,0);assert.equal(f.calls.cloud.length,0);});
test('same-account job completes normally with owner-scoped cleanup',async()=>{const f=fixture();const result=await f.run();assert.equal(result.text,'Synthetic transcript');assert.equal(f.job.ownerId,'A');assert.equal(f.calls.uploads,1);assert.equal(f.calls.functions,1);assert.equal(f.calls.localSave,1);assert.equal(f.calls.localCleanup,1);assert.equal(f.calls.cloud[0].user,'A');assert.equal(f.calls.deletes,2);});

test('failed native cancellation does not enqueue or remotely delete a possibly active job',async()=>{const f=fixture();f.job.ownerId='A';f.job.token='synthetic-local-token';f.failCancel();await f.cancel();assert.equal(f.calls.queued,0);assert.equal(f.calls.cloud.length,0);assert.equal(f.calls.deletes,0);assert.equal(f.calls.localCleanup,0);});

test('legacy, malformed and explicitly unsettled cancellation responses cannot clean local or remote parts',async()=>{for(const reply of [undefined,{}, {cancelledCount:1},{settled:false},{settled:'true'}]){const f=fixture();f.job.ownerId='A';f.job.token='synthetic-local-token';f.cancelReply(reply);await f.cancel();assert.equal(f.calls.cloud.length,0);assert.equal(f.calls.deletes,0);assert.equal(f.calls.localCleanup,0);}});

test('cancel closes server job before cloud cleanup and skips sweep on close error',async()=>{
  for(const closeError of [true,false]){
    const f=fixture({closeError});
    f.job.ownerId='A';
    await f.cancel();
    assert.deepEqual(f.calls.events,closeError?['delete','delete']:['delete','delete','cloud']);
  }
});

test('a replaced job cannot upsert again on progress, failure or retry',async()=>{
  const f=fixture({replaced:true});
  await assert.rejects(f.run());
  await assert.rejects(f.run());
  assert.equal(f.calls.state,1);
  assert.equal(f.calls.uploads,0);
  assert.equal(f.calls.events.length,4);
  for(const filters of f.calls.events)
    assert.deepEqual(filters,{user_id:'A',recording_id:'recording',current_job_id:f.job.jobId});
});

test('cancelling during an interrupted native upload stops retries and transcription', async () => {
  const started = Promise.withResolvers();
  const pending = Promise.withResolvers();
  const f = fixture({upload: () => { started.resolve(); return pending.promise; }});
  const running = f.run();
  await started.promise;
  const cancelling = f.cancel();
  pending.reject(new Error('interrupted'));
  await assert.rejects(running, error => error.constructor.name === 'TranscriptionCancelledError');
  await cancelling;
  assert.equal(f.calls.uploads, 1);
  assert.equal(f.calls.functions, 0);
  assert.equal(f.calls.localSave, 0);
  assert.equal(f.calls.localCleanup, 1);
  assert.equal(f.calls.queued, 0);
  assert.equal(f.calls.cloud.length, 1);
});

test('interrupted upload cannot retry using a different session', async () => {
  const f = fixture({upload: async () => { f.account('B'); throw new Error('offline'); }});
  await assert.rejects(f.run(), /sign in again/);
  assert.equal(f.calls.uploads, 1);
  assert.equal(f.calls.functions, 0);
  assert.equal(f.calls.deletes, 0);
  assert.equal(f.calls.cloud.length, 0);
  assert.equal(f.calls.queued, 0);
});

test('transient upload interruption recovers once for the original owner', async () => {
  const f = fixture({upload: async () => {
    if (f.calls.uploads === 1) throw new Error('offline');
    return {success: true};
  }});
  await f.run();
  assert.equal(f.calls.uploads, 2);
  assert.equal(f.calls.functions, 1);
  assert.equal(f.calls.localSave, 1);
  assert.equal(f.calls.queued, 1);
});

for(const failure of ['partError','closeError','localError','cloudError'])test(failure+' prevents a false cancellation success',async()=>{
 const f=fixture({[failure]:true});f.job.ownerId='A';f.job.token='local';assert.equal(await f.cancel(),false);
});
test('settled owner cleanup is confirmed, while account changes remain incomplete',async()=>{
 const f=fixture();f.job.ownerId='A';f.job.token='local';assert.equal(await f.cancel(),true);
 f.account('B');assert.equal(await f.cancel(),false);
});
test('native upload cancellation failure is explicitly incomplete',async()=>{
 const f=fixture();f.job.ownerId='A';f.failCancel();assert.equal(await f.cancel(),false);assert.equal(f.calls.localCleanup,0);
});
test('transcript discard refuses a different account before any delete',async()=>{
 const f=fixture();f.account('B');await assert.rejects(f.discard('recording','A'),/sign in again/);assert.equal(f.calls.deletes,0);
});
test('transcript discard surfaces remote deletion failure',async()=>{
 const f=fixture({closeError:true});await assert.rejects(f.discard('recording','A'),/cleanup is incomplete/);
});

for(const failure of ['closeError','partError','localError','cloudError'])test('completed transcript survives '+failure+' and retry performs cleanup only',async()=>{
 const f=fixture({[failure]:true});
 await assert.rejects(f.run(),e=>e.constructor.name==='TranscriptionCleanupError'&&e.transcript.text==='Synthetic transcript');
 assert.equal(f.calls.localSave,1);assert.equal(f.calls.functions,1);assert.equal(f.calls.prepares,1);assert.equal(f.calls.uploads,1);
 await assert.rejects(f.run(),e=>e.constructor.name==='TranscriptionCleanupError');
 assert.equal(f.calls.functions,1);assert.equal(f.calls.localSave,1);assert.equal(f.calls.state,1);
 f.setCleanupFaults();assert.equal((await f.run()).text,'Synthetic transcript');
 assert.equal(f.calls.localSave,1);assert.equal(f.calls.functions,1);assert.equal(f.calls.prepares,1);assert.equal(f.calls.uploads,1);
});
test('completed transcript cleanup retry rejects a different account before touching data',async()=>{
 const f=fixture({localError:true});await assert.rejects(f.run());const before={...f.calls};
 f.account('B');await assert.rejects(f.run(),/sign in again/);
 assert.equal(f.calls.functions,before.functions);assert.equal(f.calls.deletes,before.deletes);assert.equal(f.calls.localCleanup,before.localCleanup);
});
test('cleanup can finish immediately even when durable intent storage is full',async()=>{
 const f=fixture({queueError:true});assert.equal((await f.run()).text,'Synthetic transcript');
 assert.ok(f.calls.cloud.some(c=>c.user==='A'&&c.job===f.job.jobId));assert.equal(f.calls.localCleanup,1);
});
test('session loss immediately after persistence keeps the saved result terminal',async()=>{
 for(const account of [null,'B']){
  const f=fixture({save:()=>f.account(account)});
  await assert.rejects(f.run(),/sign in again/);
  assert.equal(f.job.completedTranscript?.text,'Synthetic transcript');
  assert.equal(f.calls.deletes,0);assert.equal(f.calls.cloud.length,0);
  f.account('A');assert.equal((await f.run()).text,'Synthetic transcript');
  assert.equal(f.calls.localSave,1);assert.equal(f.calls.functions,1);
  assert.equal(f.calls.prepares,1);assert.equal(f.calls.uploads,1);assert.equal(f.calls.state,1);
 }
});
