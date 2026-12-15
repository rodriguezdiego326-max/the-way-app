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
 const transcript={recordingId:a.id,text:'owned text',createdAt:a.startedAt};
 await store.saveSermonTranscript(transcript);
 await store.saveSermonTranscript({recordingId:b.id,text:'peer text',createdAt:b.startedAt});
 // Seed a pre-existing orphan directly, not through the guarded shipping writer.
 await new Promise((resolve,reject)=>{const r=factory.open('solapath-sermon-assistant',5);r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result,tx=db.transaction('transcripts','readwrite');tx.objectStore('transcripts').put({recordingId:id(9),text:'unbound text',createdAt:b.startedAt});tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);};});
 await store.saveSermonInsights({recordingId:a.id,transcriptFingerprint:'fixture',insights:{summary:'owned summary'},createdAt:a.startedAt},owner,transcript);
 const snapshot=await store.readOwnedSermonSnapshot(owner);
 assert.equal(snapshot.recordings.length,1);assert.equal(snapshot.recordings[0].meta.id,a.id);
 assert.equal(snapshot.recordings[0].transcript.text,'owned text');assert.equal(snapshot.recordings[0].insights.insights.summary,'owned summary');
 assert.equal(snapshot.captures.length,1);assert.equal(snapshot.captures[0].id,id(7));
 assert.doesNotMatch(JSON.stringify(snapshot),/peer text|unbound text/);
 assert.equal((await store.readOwnedSermonSnapshot(peer)).recordings[0].meta.id,b.id);
});
test('deletion intent survives reopening, blocks late transcript/insight writes, commits exact owner and leaves peer records',async()=>{
 const factory=new IDBFactory(),store=create(factory),a=await store.beginSermonCapture(owner,id(10)),b=await store.beginSermonCapture(peer,id(11));
 await store.finishSermonCapture(a,390000);await store.finishSermonCapture(b,390000);
 const transcript={recordingId:a.id,text:'owner',createdAt:a.startedAt};
 await store.saveSermonTranscript(transcript);
 await store.saveSermonTranscript({recordingId:b.id,text:'peer',createdAt:b.startedAt});
 await assert.rejects(store.beginSermonDeletion(peer,a.id,'recording'));
 const deletion=await store.beginSermonDeletion(owner,a.id,'recording');assert.equal(deletion.remoteClosed,false);
 const reopen=create(factory);assert.equal((await reopen.listSermonDeletions(owner)).length,1);assert.equal((await reopen.listSermonDeletions(peer)).length,0);
 await assert.rejects(reopen.saveSermonTranscript({recordingId:a.id,text:'late',createdAt:a.startedAt}));
 await assert.rejects(reopen.saveSermonInsights({recordingId:a.id,transcriptFingerprint:'late',insights:{},createdAt:a.startedAt},owner,transcript));
 await assert.rejects(reopen.readOwnedSermonSnapshot(owner));
 await assert.rejects(reopen.completeSermonDeletion(deletion));
 await reopen.markSermonDeletionRemoteClosed(deletion);await reopen.completeSermonDeletion(deletion);
 assert.equal(await reopen.getSermonRecording(a.id),null);assert.equal(await reopen.getSermonTranscript(a.id),null);assert.equal((await reopen.listSermonDeletions(owner)).length,0);
 await assert.rejects(reopen.saveSermonTranscript({recordingId:a.id,text:'late',createdAt:a.startedAt}));
 assert.equal((await reopen.getSermonTranscript(b.id)).text,'peer');
});

test('saving Insights checks the current transcript and owner in the same transaction', async () => {
  const store = create(new IDBFactory());
  const capture = await store.beginSermonCapture(owner, id(21));
  await store.finishSermonCapture(capture, 390000);
  const transcript = { recordingId: capture.id, text: 'first transcript', createdAt: capture.startedAt };
  const insights = { recordingId: capture.id, transcriptFingerprint: 'first', insights: {}, createdAt: capture.startedAt };
  await store.saveSermonTranscript(transcript);
  await assert.rejects(store.saveSermonInsights(insights, peer, transcript), /Recording unavailable/);
  await store.saveSermonTranscript({ ...transcript, text: 'replacement' });
  await assert.rejects(store.saveSermonInsights(insights, owner, transcript), /Transcript changed/);
  assert.equal(await store.getSermonInsights(capture.id), null);
});
test('pending capture erasure is atomic, rejects adoption and preserves peer capture',async()=>{
 const store=create(new IDBFactory());const a=await store.beginSermonCapture(owner,id(12)),b=await store.beginSermonCapture(peer,id(13));
 const deletion=await store.beginSermonDeletion(owner,a.id,'capture');
 await assert.rejects(store.finishSermonCapture(a,390000));await assert.rejects(store.forgetSermonCapture(a));
 await store.completeSermonDeletion(deletion);assert.equal((await store.listSermonCaptureIntents(owner)).length,0);
 assert.equal((await store.listSermonCaptureIntents(peer))[0].id,b.id);assert.equal((await store.listSermonDeletions(owner)).length,0);
});
test('ambiguous native filename aliases across owners block deletion and retain both records',async()=>{
 const store=create(new IDBFactory());
 const a=await store.saveSermonRecording({profileId:owner,fileName:'LEGACY.m4a',startedAt:'2026-12-14',durationMs:10});
 const b=await store.saveSermonRecording({profileId:peer,fileName:'legacy.m4a',startedAt:'2026-12-14',durationMs:10});
 await assert.rejects(store.beginSermonDeletion(owner,a.id,'recording'));
 assert.ok(await store.getSermonRecording(a.id));assert.ok(await store.getSermonRecording(b.id));assert.equal((await store.listSermonDeletions(owner)).length,0);
});
test('audio export binding is owner-specific, saved-only and refuses pending deletion',async()=>{
 const s=create(new IDBFactory()),intent=await s.beginSermonCapture(owner,id(8));
 await assert.rejects(s.readOwnedAudioExportBinding(owner,id(8)));
 await s.finishSermonCapture(intent,1000);
 assert.equal(await s.readOwnedAudioExportBinding(owner,id(8)),id(8)+'.m4a');
 await assert.rejects(s.readOwnedAudioExportBinding(peer,id(8)));
 await s.beginSermonDeletion(owner,id(8),'recording');
 await assert.rejects(s.readOwnedAudioExportBinding(owner,id(8)));
});
