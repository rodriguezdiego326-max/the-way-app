// Actual shipping IndexedDB transactions against fake-indexeddb; simulator
// relaunch gate separately exercises physical WebKit persistence.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {IDBFactory,IDBObjectStore} from 'fake-indexeddb';
const code=ts.transpileModule(readFileSync('src/lib/sermonRecordingStore.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const owner='50000000-0000-4000-8000-000000000011',peer='50000000-0000-4000-8000-000000000012';
const id=n=>'50000000-0000-4000-8000-0000000000'+String(n).padStart(2,'0');
const create=factory=>{const exports={};vm.runInNewContext(code,{exports,indexedDB:factory,crypto,Date,Number,Error,Promise});return exports;};
test('capture intent survives a fresh store instance; adoption is atomic, idempotent and owner bound',async()=>{
 const factory=new IDBFactory(),first=create(factory),intent=await first.beginSermonCapture(owner,id(1));
 const second=create(factory);
 assert.equal((await second.listSermonCaptureIntents(owner)).length,1);
 assert.equal((await second.listSermonCaptureIntents(peer)).length,0);
 await assert.rejects(second.finishSermonCapture({...intent,profileId:peer},1000));
 assert.equal((await second.listSermonCaptureIntents(owner)).length,1);
 await assert.rejects(second.beginSermonCapture(owner,id(1)));
 const saved=await second.finishSermonCapture(intent,1000);assert.equal(saved.profileId,owner);
 await second.updateSermonRecordingDetails(saved.id,{title:'Preserve title',preacher:null,serviceName:null});
 const again=await first.finishSermonCapture(intent,2000);assert.equal(again.title,'Preserve title');assert.equal(again.durationMs,1000);
 assert.equal((await first.listSermonCaptureIntents(owner)).length,0);
 assert.equal((await first.listSermonRecordings(owner)).length,1);
 assert.equal((await first.listSermonRecordings(peer)).length,0);
});
test('failed recording insert cannot clear intent; retry succeeds',async()=>{
 const store=create(new IDBFactory()),intent=await store.beginSermonCapture(owner,id(2)),original=IDBObjectStore.prototype.add;
 IDBObjectStore.prototype.add=function(value,...args){if(this.name==='recordings')throw Error('synthetic quota');return original.call(this,value,...args);};
 try {await assert.rejects(store.finishSermonCapture(intent,1000));}
 finally {IDBObjectStore.prototype.add=original;}
 assert.equal((await store.listSermonCaptureIntents(owner)).length,1);assert.equal(await store.getSermonRecording(intent.id),null);
 await store.finishSermonCapture(intent,1000);assert.equal((await store.listSermonCaptureIntents(owner)).length,0);
});
test('version 3 existing recordings survive the additive capture-intent schema upgrade',async()=>{
 const factory=new IDBFactory();
 await new Promise((resolve,reject)=>{
  const req=factory.open('solapath-sermon-assistant',3);
  req.onupgradeneeded=()=>{const db=req.result;const s=db.createObjectStore('recordings',{keyPath:'id'});s.createIndex('profileId','profileId');s.put({id:id(3),profileId:owner,fileName:'legacy.m4a',startedAt:'2026-12-14T00:00:00Z',title:'Existing',durationMs:123});};
  req.onerror=()=>reject(req.error);req.onsuccess=()=>{req.result.close();resolve();};
 });
 const store=create(factory);assert.equal((await store.listSermonRecordings(owner))[0].title,'Existing');
 await store.beginSermonCapture(owner,id(4));assert.equal((await store.listSermonCaptureIntents(owner)).length,1);
});
test('owner snapshot joins only exact owned metadata, transcripts and insights, excludes unbound children and captures',async()=>{
 const factory=new IDBFactory(),store=create(factory);
 const a=await store.beginSermonCapture(owner,id(5)),b=await store.beginSermonCapture(peer,id(6));
 await store.finishSermonCapture(a,390000);await store.finishSermonCapture(b,390000);
 await store.beginSermonCapture(owner,id(7));await store.beginSermonCapture(peer,id(8));
 await store.saveSermonTranscript({recordingId:a.id,text:'owned text',createdAt:a.startedAt});
 await store.saveSermonTranscript({recordingId:b.id,text:'peer text',createdAt:b.startedAt});
 await store.saveSermonTranscript({recordingId:id(9),text:'unbound text',createdAt:b.startedAt});
 await store.saveSermonInsights({recordingId:a.id,transcriptFingerprint:'fixture',insights:{summary:'owned summary'},createdAt:a.startedAt});
 const snapshot=await store.readOwnedSermonSnapshot(owner);
 assert.equal(snapshot.recordings.length,1);assert.equal(snapshot.recordings[0].meta.id,a.id);
 assert.equal(snapshot.recordings[0].transcript.text,'owned text');assert.equal(snapshot.recordings[0].insights.insights.summary,'owned summary');
 assert.equal(snapshot.captures.length,1);assert.equal(snapshot.captures[0].id,id(7));
 assert.doesNotMatch(JSON.stringify(snapshot),/peer text|unbound text/);
 assert.equal((await store.readOwnedSermonSnapshot(peer)).recordings[0].meta.id,b.id);
});
