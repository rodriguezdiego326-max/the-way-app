// The first fourteen scenarios mirror the passing integrated desktop suite, now with
// native splitting/upload tasks/cleanup and physical WebKit/IndexedDB when installed.
import {createElement as h} from 'react';
import {createRoot} from 'react-dom/client';
import Screen from '../../src/screens/SermonRecordingDetailScreen.tsx';
import {LanguageProvider} from '../../src/lib/i18n.tsx';
import * as storage from '../../src/lib/sermonRecordingStore.ts';
import {watchAudioCleanup} from '../../src/lib/watchAudioCleanup.ts';
import * as journal from '../../src/lib/transcriptionRecoveryJournal.ts';
import {exportCleanupQueue} from '../../src/lib/transcriptionCleanupQueue.ts';
import {realNative} from './native-boundary.mjs';
import {backend,deferred,owner,peer} from './backend.mjs';
import {clipboardFailure} from './clipboard-boundary.mjs';
import assert from './assert.mjs';
const cases=[];
const test=(name,body)=>cases.push({name,body});
const act=async fn=>{await fn();await new Promise(resolve=>setTimeout(resolve,0));};
export async function runCases(progress){
 const passed=[];
 for(const entry of cases){
  const cleanup=[];progress(passed.length,entry.name);
  try{await entry.body({after:fn=>cleanup.push(fn)});passed.push(entry.name);}
  finally{for(const fn of cleanup)await fn();}
 }
 assert.equal(passed.length,18);
 await new Promise((resolve,reject)=>{
  const request=indexedDB.open('solapath-sermon-assistant',3);
  request.onerror=()=>reject(request.error);
  request.onsuccess=()=>{
   const db=request.result,names=[...db.objectStoreNames],tx=db.transaction(names,'readonly');
   let nonempty=false;
   for(const name of names){const count=tx.objectStore(name).count();count.onsuccess=()=>{if(count.result!==0)nonempty=true;};}
   tx.oncomplete=()=>{db.close();nonempty?reject(Error('Generated local records remain')):resolve();};
   tx.onerror=()=>{db.close();reject(tx.error);};
  };
 });
 localStorage.clear();globalThis.__flow.objects.clear();
 return passed;
}
const english=['First synthetic teaching. This shared overlap appears only once.','This shared overlap appears only once. Closing synthetic teaching.'];
const spanish=['Primera enseñanza sintética. Esta frase compartida aparece una sola vez.','Esta frase compartida aparece una sola vez. Enseñanza sintética final.'];
async function fixture(t,{language='en'}={}){
  localStorage.clear();localStorage.setItem('solapath_ui_language',language);
  const state=backend(language==='es'?spanish:english,realNative);globalThis.__flow=state;await realNative.probe({prepare:true,language});
  const records=[];
  for(const [profileId,fileName] of [[owner,'a.m4a'],[owner,'next.m4a'],[peer,'peer.m4a']]){
    const meta=await storage.saveSermonRecording({profileId,fileName,durationMs:390000,startedAt:'2026-12-14T20:00:00Z'});
    await storage.updateSermonRecordingDetails(meta.id,{title:fileName,preacher:null,serviceName:null});
    records.push(meta);state.originals.add(fileName);
  }
  const host=document.getElementById('root'),root=createRoot(host);let mounted=true,done=0;
  const flush=()=>act(async()=>{await new Promise(resolve=>setTimeout(resolve,25));});
  const until=async predicate=>{for(let n=0;n<1200;n++){await flush();if(await predicate())return;}assert.fail('Timed out; screen: '+host.textContent.slice(0,800));};
  const render=async(record=records[0],account=owner)=>{
    state.account=account;
    await act(async()=>root.render(h(LanguageProvider,null,h(Screen,{recordingId:record.id,fresh:false,interrupted:false,profile:account?{id:account}:null,
      onDone:()=>{done++;},onOpenBible(){},onContinueInAsk(){},onViewSharedDiscussion(){},onOpenFamilyDiscussion(){}}))));
    await flush();
  };
  const button=label=>[...host.querySelectorAll('button')].find(b=>label instanceof RegExp?label.test(b.textContent):b.textContent.trim()===label);
  const click=async label=>{const b=button(label);assert.ok(b,'Missing button '+label+'; '+host.textContent.slice(0,500));assert.ok(!b.disabled);await act(async()=>b.click());await flush();};
  const confirmDelete=async()=>{const b=host.querySelector('[role=dialog] button');assert.ok(b);assert.ok(!b.disabled);await act(async()=>b.click());await flush();};
  const start=async()=>{await click(language==='es'?'Transcribir sermón':'Transcribe Sermon');if(host.querySelector('[role=dialog]'))await click(language==='es'?'Continuar y transcribir':'Continue & Transcribe');};
  const ready=()=>button(/Transcript ready|Transcripción lista/);
  const queue=()=>exportCleanupQueue(localStorage,owner);
  const leave=async()=>{
    await act(async()=>root.render(null));
    // WebKit may commit a concurrent root after the timer yield. Wait for the
    // actual unmount so a following render cannot retain the previous view.
    await until(()=>host.childElementCount===0);
  };
  t.after(async()=>{
    state.prepareGate?.resolve();state.providerGate?.resolve();state.localError=false;state.cloudError=false;state.deleteError=false;
    if(mounted){await act(async()=>root.unmount());mounted=false;}
    for(let n=0;n<10;n++)await flush();
    await realNative.stopPlayback();
    for(const token of state.parts)await realNative.cleanupTranscriptionParts({token});
    state.parts.clear();
    const proof=await realNative.probe({expected:[...state.originals]});assert.ok(proof.originalsIntact);assert.equal(proof.temporaryFiles,0);
    await realNative.probe({finish:true});
    state.account=null;
    for(const meta of records)await storage.deleteSermonRecordingMeta(meta.id);
  });
  await render();await until(()=>button(language==='es'?'Transcribir sermón':'Transcribe Sermon'));
  return{state,records,host,render,button,click,confirmDelete,start,ready,queue,until,flush,leave,get done(){return done;}};
}
function remoteClean(f){assert.equal(f.state.objects.size,1);assert.ok(f.state.objects.has(f.state.control));assert.ok(Object.values(f.state.rows).every(r=>!r.length));assert.equal(f.state.parts.size,0);}

for(const language of ['en','es']){
  test(language+' normal screen consent, multipart completion, persistence and reopen',async t=>{
    const f=await fixture(t,{language});await f.click(language==='es'?'Transcribir sermón':'Transcribe Sermon');
    assert.equal(f.state.calls.provider.length,0);await f.click(language==='es'?'Cancelar':'Cancel');assert.equal(f.state.calls.provider.length,0);
    await f.start();await f.until(f.ready);
    const saved=await storage.getSermonTranscript(f.records[0].id);assert.ok(saved);
    assert.equal((saved.text.match(language==='es'?/Esta frase compartida aparece una sola vez/g:/This shared overlap appears only once/g)||[]).length,1);
    assert.deepEqual(f.state.calls.provider,[0,1]);remoteClean(f);assert.equal(f.queue().length,0);assert.ok(f.state.originals.has('a.m4a'));
    await f.click(/Transcript ready|Transcripción lista/);assert.ok(f.host.textContent.includes(saved.text));
    await f.leave();await f.render();await f.until(f.ready);assert.deepEqual(f.state.calls.provider,[0,1]);
  });
  test(language+' actual transcript screen keeps saved text while native cleanup is retried',async t=>{
    const f=await fixture(t,{language});f.state.localError=true;await f.start();await f.until(f.ready);
    const saved=await storage.getSermonTranscript(f.records[0].id);await f.click(/Transcript ready|Transcripción lista/);
    assert.ok(f.host.textContent.includes(saved.text));assert.ok(!f.button(/Retranscribe|Volver a transcribir/));
    await f.click(language==='es'?'Reintentar limpieza':'Retry cleanup');await f.until(()=>f.button(language==='es'?'Reintentar limpieza':'Retry cleanup'));
    assert.deepEqual(f.state.calls.provider,[0,1]);f.state.localError=false;
    await f.click(language==='es'?'Reintentar limpieza':'Retry cleanup');await f.until(()=>f.button(/Retranscribe|Volver a transcribir/));
    assert.ok(f.host.textContent.includes(saved.text));assert.deepEqual(f.state.calls.provider,[0,1]);remoteClean(f);
  });
}

test('pre-dispatch interruption resumes the second part without retranscribing the first',async t=>{
  const f=await fixture(t);f.state.interruptBeforePart=1;await f.start();await f.until(()=>f.button('Try Again'));
  assert.deepEqual(f.state.calls.provider,[0]);assert.equal(await storage.getSermonTranscript(f.records[0].id),null);
  await f.click('Try Again');await f.until(f.ready);assert.deepEqual(f.state.calls.provider,[0,1]);remoteClean(f);
});
test('leaving during native preparation waits for late parts and preserves original recordings',async t=>{
  const f=await fixture(t);f.state.prepareGate=deferred();await f.start();await f.until(()=>f.state.calls.prepare===1);
  await f.render(f.records[1]);f.state.prepareGate.resolve();await f.until(()=>f.state.calls.cancel>=2&&f.state.parts.size===0);
  assert.equal(f.state.calls.provider.length,0);assert.equal(await storage.getSermonTranscript(f.records[0].id),null);
  assert.ok(f.host.textContent.includes('next.m4a'));assert.ok(!f.ready());remoteClean(f);assert.equal(f.state.originals.size,3);
});
test('leaving during provider work prevents a late result from recreating closed rows or local text',async t=>{
  const f=await fixture(t);f.state.providerGate=deferred();await f.start();await f.until(()=>f.state.activeProvider===1);
  await f.leave();await f.until(()=>f.state.calls.cancel>0);f.state.providerGate.resolve();await f.until(()=>f.state.activeProvider===0&&f.state.calls.cancel>=2);
  assert.equal(await storage.getSermonTranscript(f.records[0].id),null);remoteClean(f);assert.equal(f.host.textContent,'');
});
test('account change hides old text and cannot clean old-owner rows using the new session',async t=>{
  const f=await fixture(t);f.state.providerGate=deferred();await f.start();await f.until(()=>f.state.activeProvider===1);
  await f.render(f.records[2],peer);const deletes=f.state.calls.deletes.length;f.state.providerGate.resolve();await f.until(()=>f.state.activeProvider===0);
  await f.flush();assert.ok(f.host.textContent.includes('peer.m4a'));assert.ok(!f.host.textContent.includes('synthetic teaching'));
  assert.equal(f.state.calls.deletes.length,deletes);assert.equal(await storage.getSermonTranscript(f.records[0].id),null);
  assert.ok(f.state.rows.sermon_transcripts.some(r=>r.user_id===owner));assert.ok(f.state.objects.has(f.state.control));
});
test('foreign and signed-out screen cannot load playback, transcript or start work',async t=>{
  const f=await fixture(t);await storage.saveSermonTranscript({recordingId:f.records[0].id,text:'private owner text',createdAt:'2026-12-14'});
  await f.render(f.records[0],peer);await f.until(()=>/could not be found/.test(f.host.textContent));
  assert.ok(!f.host.textContent.includes('private owner text'));assert.ok(!f.ready());assert.equal(f.state.calls.prepare,0);
  await f.render(f.records[0],null);assert.match(f.host.textContent,/sign in again/);assert.equal(f.state.calls.playback,0);
});
test('durable completed cloud cleanup survives remount and drains only for the owner',async t=>{
  const f=await fixture(t);f.state.cloudError=true;await f.start();await f.until(f.ready);assert.equal(f.queue().length,1);
  const saved=await storage.getSermonTranscript(f.records[0].id);await f.leave();await f.flush();
  f.state.account=peer;f.state.cloudError=false;const stopPeer=watchAudioCleanup(peer);await f.flush();stopPeer();assert.equal(f.queue().length,1);
  f.state.account=owner;const stop=watchAudioCleanup(owner);await f.until(()=>f.queue().length===0);stop();
  await f.render();await f.until(f.ready);assert.deepEqual(await storage.getSermonTranscript(f.records[0].id),saved);
  assert.deepEqual(f.state.calls.provider,[0,1]);remoteClean(f);
});
test('recording deletion preserves local content on remote failure and removes it only after confirmed retry',async t=>{
  const f=await fixture(t);await f.start();await f.until(f.ready);f.state.deleteError=true;
  await f.click('Delete');await f.confirmDelete();await f.until(()=>/could not be deleted/.test(f.host.textContent));
  assert.ok(await storage.getSermonTranscript(f.records[0].id));assert.ok(f.state.originals.has('a.m4a'));assert.equal(f.done,0);
  f.state.deleteError=false;await f.confirmDelete();await f.until(()=>f.done===1);
  assert.equal(await storage.getSermonTranscript(f.records[0].id),null);assert.equal(await storage.getSermonRecording(f.records[0].id),null);
  assert.ok(!f.state.originals.has('a.m4a'));assert.ok(f.state.originals.has('peer.m4a'));assert.ok(await storage.getSermonRecording(f.records[2].id));
});
test('IndexedDB write failure preserves original audio and retry saves without repeating provider work',async t=>{
  const f=await fixture(t),put=IDBObjectStore.prototype.put;let fail=true;
  IDBObjectStore.prototype.put=function(value,...args){if(fail&&this.name==='transcripts')throw new DOMException('synthetic quota','QuotaExceededError');return put.call(this,value,...args);};
  t.after(()=>{IDBObjectStore.prototype.put=put;});
  await f.start();await f.until(()=>f.button('Try Again'));assert.equal(await storage.getSermonTranscript(f.records[0].id),null);assert.ok(f.state.originals.has('a.m4a'));
  fail=false;await f.click('Try Again');await f.until(f.ready);assert.deepEqual(f.state.calls.provider,[0,1]);remoteClean(f);
});
test('rapid confirmation taps cannot start overlapping jobs or repeat provider work',async t=>{
  const f=await fixture(t);await f.click('Transcribe Sermon');const confirm=f.button('Continue & Transcribe');assert.ok(confirm);
  await act(async()=>{confirm.click();confirm.click();});await f.until(f.ready);
  assert.equal(f.state.calls.prepare,1);assert.deepEqual(f.state.calls.provider,[0,1]);remoteClean(f);
});
test('clipboard failure keeps the stored transcript and presents manual-copy guidance',async t=>{
  const f=await fixture(t);clipboardFailure.value=true;t.after(()=>{clipboardFailure.value=false;});
  await f.start();await f.until(f.ready);const saved=await storage.getSermonTranscript(f.records[0].id);
  await f.click(/Transcript ready/);await f.click('Copy Transcript');assert.match(f.host.textContent,/select the text and copy it instead/);
  assert.ok(f.host.textContent.includes(saved.text));assert.deepEqual(await storage.getSermonTranscript(f.records[0].id),saved);
  assert.deepEqual(f.state.calls.provider,[0,1]);
});

test('leaving during a native upload waits for real task cancellation and cleanup',async t=>{
 const f=await fixture(t);await realNative.probe({holdUploads:true});
 t.after(()=>realNative.probe({holdUploads:false}));
 await f.start();await f.until(async()=> (await realNative.probe()).pendingUploads>0);
 await f.leave();await f.until(()=>f.state.calls.cancel>=2&&f.state.parts.size===0);
 const proof=await realNative.probe();assert.equal(proof.pendingUploads,0);assert.ok(proof.stoppedUploads>0);
 assert.equal(f.state.calls.provider.length,0);assert.equal(await storage.getSermonTranscript(f.records[0].id),null);
 remoteClean(f);assert.equal(f.state.originals.size,3);
});

test('abandoned journal with real native parts and saved transcript recovers without redispatch',async t=>{
  const f=await fixture(t);await f.leave();
  const recording=f.records[0],job=crypto.randomUUID();
  journal.rememberRecovery(localStorage,owner,recording.id,job);
  journal.setPendingDispatch(localStorage,owner,job,0);
  await f.state.native.prepareTranscriptionParts({fileName:'a.m4a',token:job});
  f.state.rows.sermon_transcripts.push({user_id:owner,recording_id:recording.id,current_job_id:job,status:'processing',part_count:2});
  f.state.objects.set(owner+'/'+job+'/part-0.m4a',new Blob(['synthetic upload marker']));
  await storage.saveSermonTranscript({recordingId:recording.id,text:'Saved before interruption',createdAt:'2026-12-14'});
  f.state.localError=true;await f.render();await f.until(()=>f.button('Retry cleanup'));
  assert.ok(f.ready());assert.equal(journal.listRecovery(localStorage,owner).length,1);
  f.state.localError=false;await f.click('Retry cleanup');await f.until(()=>!f.button('Retry cleanup'));
  assert.equal((await storage.getSermonTranscript(recording.id)).text,'Saved before interruption');
  assert.deepEqual(f.state.calls.invokes,[]);assert.equal(journal.listRecovery(localStorage,owner).length,0);
  remoteClean(f);
});
test('lost response after part persistence recovers exact part without redispatch',async t=>{
  const f=await fixture(t);f.state.loseAfterPart=0;await f.start();await f.until(()=>f.button('Try Again'));
  assert.equal(journal.listRecovery(localStorage,owner)[0].pendingPart,0);
  await f.click('Try Again');await f.until(f.ready);
  assert.deepEqual(f.state.calls.invokes,[0,1]);assert.deepEqual(f.state.calls.provider,[0,1]);remoteClean(f);
});
test('unconfirmed dispatch cannot be repeated by retry and remains until explicit cleanup',async t=>{
  const f=await fixture(t);f.state.loseBeforePart=0;await f.start();await f.until(()=>f.button('Try Again'));
  await f.click('Try Again');await f.until(()=>/previous transcription request could not be confirmed/.test(f.host.textContent));
  assert.deepEqual(f.state.calls.invokes,[0]);assert.deepEqual(f.state.calls.provider,[]);
  assert.equal(journal.listRecovery(localStorage,owner)[0].pendingPart,0);
  await f.click('Cancel');await f.until(()=>f.button('Transcribe Sermon'));
  assert.equal(journal.listRecovery(localStorage,owner).length,0);remoteClean(f);
});
