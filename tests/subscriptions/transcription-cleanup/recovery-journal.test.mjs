import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),peer=id(2),record=id(3),job=id(4),key=o=>'solapath.transcriptionRecovery.v1.'+o;
const compile=name=>ts.transpileModule(readFileSync('src/lib/'+name+'.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function fixture() {
 const values=new Map(),storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 const journal={},calls=[];let complete=true,gate=null,current=owner;
 vm.runInNewContext(compile('transcriptionRecoveryJournal'),{exports:journal});
 const api={};
 vm.runInNewContext(compile('transcriptionRecovery'),{exports:api,localStorage:storage,require:n=>n==='@/lib/supabase'?{supabase:{auth:{getSession:async()=>({data:{session:{user:{id:current}}}})}}}:n==='@/lib/transcriptionRecoveryJournal'?journal:n==='@/lib/sermonRecordingStore'?{isSermonAccountErasureActive:()=>false}:{cancelTranscriptionJob:async j=>{calls.push(j);if(gate)await gate;return complete;}}});
 return{journal,api,storage,values,calls,complete:v=>complete=v,gate:v=>gate=v,switchTo:v=>current=v};
}
test('restart intent survives new reader, excludes other owner, rejects duplicate recordings and stores no payload',()=>{
 const f=fixture();f.journal.rememberRecovery(f.storage,owner,record,job);
 f.journal.setPendingDispatch(f.storage,owner,job,0);
 const restarted={};vm.runInNewContext(compile('transcriptionRecoveryJournal'),{exports:restarted});
 assert.deepEqual(JSON.parse(f.storage.getItem(key(owner))),[{recordingId:record,jobId:job,pendingPart:0}]);
 assert.equal(restarted.pendingDispatch(f.storage,owner,job),0);assert.equal(restarted.listRecovery(f.storage,peer).length,0);
 assert.throws(()=>restarted.rememberRecovery(f.storage,owner,record,id(5)));
 assert.throws(()=>restarted.setPendingDispatch(f.storage,owner,job,0));
 assert.throws(()=>restarted.pendingDispatch(f.storage,peer,job));
});
test('corrupt or unwritable journal is fail closed and never silently reset',()=>{
 const f=fixture();f.storage.setItem(key(owner),'not-json');
 assert.throws(()=>f.api.beginDurableJob({recordingId:record,jobId:job},owner));
 assert.equal(f.storage.getItem(key(owner)),'not-json');f.storage.removeItem(key(owner));
 f.storage.setItem=()=>{throw Error('quota');};const work={recordingId:record,jobId:job};
 assert.throws(()=>f.api.beginDurableJob(work,owner));assert.equal(work.durability,undefined);
});
test('foreground skips live work, abandoned closure is exact and only confirmed cleanup clears journal',async()=>{
 const f=fixture();const work={recordingId:record,jobId:job};f.api.beginDurableJob(work,owner);
 assert.equal(work.token,job);work.durability.mark(1);
 await f.api.recoverAbandonedJobs(owner);assert.equal(f.calls.length,0);
 assert.equal(await f.api.recoverRecording(owner,record),false);
 f.api.releaseDurableJob(work,false);f.complete(false);
 assert.equal(await f.api.recoverRecording(owner,record),false);assert.equal(f.journal.pendingDispatch(f.storage,owner,job),1);
 await f.api.recoverAbandonedJobs(peer);assert.equal(f.calls.length,1);
 f.switchTo(peer);await f.api.recoverAbandonedJobs(owner);assert.equal(f.calls.length,1);
 f.switchTo(owner);f.complete(true);await f.api.recoverAbandonedJobs(owner);
 assert.equal(f.calls.length,2);assert.equal(f.calls[1].ownerId,owner);assert.equal(f.calls[1].recordingId,record);
 assert.equal(f.calls[1].token,job);assert.equal(f.calls[1].jobId,job);assert.equal(f.calls[1].cancelled,true);
 assert.equal(f.journal.listRecovery(f.storage,owner).length,0);
});
test('simultaneous foreground and screen recovery share one cleanup and prevent a new job before closure',async()=>{
 const f=fixture();f.journal.rememberRecovery(f.storage,owner,record,job);
 let finish;f.gate(new Promise(r=>finish=r));
 const a=f.api.recoverRecording(owner,record),b=f.api.recoverAbandonedJobs(owner);
 await new Promise(r=>setImmediate(r));assert.equal(f.calls.length,1);assert.throws(()=>f.api.beginDurableJob({recordingId:record,jobId:id(5)},owner));
 finish();assert.equal(await a,true);await b;
 assert.equal(f.calls.length,1);assert.equal(f.journal.listRecovery(f.storage,owner).length,0);
});
test('account deletion clears original intent and blocks a late dispatch or re-enqueue',()=>{
 const f=fixture();const work={recordingId:record,jobId:job};f.api.beginDurableJob(work,owner);
 f.journal.rememberRecovery(f.storage,peer,id(5),id(6));f.journal.clearClosedRecovery(f.storage,owner);
 assert.throws(()=>work.durability.mark(0));assert.throws(()=>f.api.beginDurableJob({recordingId:record,jobId:id(7)},owner));
 assert.equal(f.journal.listRecovery(f.storage,peer).length,1);
});
