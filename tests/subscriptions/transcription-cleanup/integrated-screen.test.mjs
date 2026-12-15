// Full normal-screen composition with actual storage implementation. IndexedDB
// is emulated by fake-indexeddb; platform and service boundaries are synthetic.
import {randomUUID} from 'node:crypto';
import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {indexedDB,IDBKeyRange,IDBObjectStore} from 'fake-indexeddb';
import {backend,deferred,owner,peer} from './integrated-backend.mjs';

const dom=new JSDOM('<div id="root"></div>',{url:'https://offline.invalid'});
for(const name of ['window','document','HTMLElement','Node','NodeFilter','MutationObserver','localStorage','navigator'])
  Object.defineProperty(globalThis,name,{value:dom.window[name],configurable:true});
Object.assign(globalThis,{indexedDB,IDBKeyRange,IS_REACT_ACT_ENVIRONMENT:true});
const {createElement:h,act}=await import('react');
const {createRoot}=await import('react-dom/client');
const require=createRequire(import.meta.url);
const boundary={
  '@capacitor/share':`export const Share={share:async()=>{throw Error("Share sheet disabled")}};`,
  '@/lib/supabase':`export const supabase=new Proxy({}, {get:(_,key)=>globalThis.__flow.api[key]});`,
  '@capacitor/core':`export const Capacitor={getPlatform:()=> 'ios'};export const registerPlugin=name=>new Proxy({}, {get:(_,key)=>(...args)=>{if(name!=='SermonRecorder')throw Error('unexpected native plugin');return globalThis.__flow.native[key](...args);}});`,
  '@capacitor/app':`export const App={addListener:async(name,fn)=>{if(name!=='appStateChange')throw Error('unexpected app event');const state=globalThis.__flow;state.listeners.add(fn);return{remove:async()=>state.listeners.delete(fn)};}};`,
  '@/screens/SermonInsightsScreen':`export default ()=>null;`,
  '@/screens/SermonStudyScreen':`export default ()=>null;`,
};
const entry=`export {default as Screen} from './src/screens/SermonRecordingDetailScreen.tsx';
 export {LanguageProvider} from './src/lib/i18n.tsx';export * as storage from './src/lib/sermonRecordingStore.ts';
 export {watchAudioCleanup} from './src/lib/watchAudioCleanup.ts';export {exportCleanupQueue} from './src/lib/transcriptionCleanupQueue.ts';export * as journal from './src/lib/transcriptionRecoveryJournal.ts';`;
const bundle=await build({stdin:{contents:entry,resolveDir:process.cwd()},tsconfig:'tsconfig.app.json',bundle:true,write:false,metafile:true,
  format:'esm',platform:'node',jsx:'automatic',define:{'import.meta.env.VITE_SUPABASE_URL':'"https://offline.invalid"','import.meta.env.VITE_SUPABASE_ANON_KEY':'"synthetic"'},
  plugins:[{name:'external-boundaries',setup(b){
    b.onResolve({filter:/^(react(?:\/|$)|lucide-react$)/},a=>({path:pathToFileURL(require.resolve(a.path)).href,external:true}));
    b.onResolve({filter:/.*/},a=>Object.hasOwn(boundary,a.path)?{path:a.path,namespace:'boundary'}:undefined);
    b.onLoad({filter:/.*/,namespace:'boundary'},a=>({contents:boundary[a.path]}));
  }}],
});
for(const file of ['src/screens/SermonRecordingDetailScreen.tsx','src/screens/SermonTranscriptScreen.tsx','src/hooks/useSermonTranscription.ts','src/lib/sermonTranscription.ts','src/lib/sermonRecordingStore.ts','src/lib/transcriptionCleanupRetry.ts','src/lib/transcriptionTempCleanup.ts','src/lib/transcriptionCleanupQueue.ts','src/lib/transcriptionRecovery.ts','src/lib/transcriptionRecoveryJournal.ts','src/components/sermon/SermonPlaybackPanel.tsx'])
  assert.ok(Object.hasOwn(bundle.metafile.inputs,file),'must exercise shipping module '+file);
const generated=mkdtempSync(join(tmpdir(),'solapath-screen-flow-'));
writeFileSync(join(generated,'bundle.mjs'),bundle.outputFiles[0].text);
const {Screen,LanguageProvider,storage,watchAudioCleanup,exportCleanupQueue,journal}=await import(pathToFileURL(join(generated,'bundle.mjs')).href);
after(()=>{dom.window.close();rmSync(generated,{recursive:true,force:true});});
const english=['First synthetic teaching. This shared overlap appears only once.','This shared overlap appears only once. Closing synthetic teaching.'];
const spanish=['Primera enseñanza sintética. Esta frase compartida aparece una sola vez.','Esta frase compartida aparece una sola vez. Enseñanza sintética final.'];
async function fixture(t,{language='en'}={}){
  localStorage.clear();localStorage.setItem('solapath_ui_language',language);
  const state=backend(language==='es'?spanish:english);globalThis.__flow=state;
  const records=[];
  for(const [profileId,fileName] of [[owner,'a.m4a'],[owner,'next.m4a'],[peer,'peer.m4a']]){
    const meta=await storage.saveSermonRecording({profileId,fileName,durationMs:12000,startedAt:'2026-12-14T20:00:00Z'});
    await storage.updateSermonRecordingDetails(meta.id,{title:fileName,preacher:null,serviceName:null});
    records.push(meta);state.originals.add(fileName);
  }
  const host=document.getElementById('root'),root=createRoot(host);let mounted=true,done=0;
  const flush=()=>act(async()=>{await new Promise(resolve=>setTimeout(resolve,5));});
  const until=async predicate=>{for(let n=0;n<200;n++){await flush();if(await predicate())return;}assert.fail('Timed out; screen: '+host.textContent.slice(0,800));};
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
  const leave=()=>act(async()=>root.render(null));
  t.after(async()=>{
    state.prepareGate?.resolve();state.providerGate?.resolve();state.localError=false;state.cloudError=false;state.deleteError=false;
    if(mounted){await act(async()=>root.unmount());mounted=false;}
    for(let n=0;n<10;n++)await flush();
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
  const f=await fixture(t);Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('synthetic denied clipboard');}}});
  await f.start();await f.until(f.ready);const saved=await storage.getSermonTranscript(f.records[0].id);
  await f.click(/Transcript ready/);await f.click('Copy Transcript');assert.match(f.host.textContent,/select the text and copy it instead/);
  assert.ok(f.host.textContent.includes(saved.text));assert.deepEqual(await storage.getSermonTranscript(f.records[0].id),saved);
  assert.deepEqual(f.state.calls.provider,[0,1]);
});

// Explicit restart model: the durable journal and native/server artifacts
// survive, but the new screen has no live job/promise. This is not an OS kill.
async function seedAbandoned(f, {saved=false, pendingPart=0}={}) {
  await f.leave();
  const recording=f.records[0], job=randomUUID();
  journal.rememberRecovery(localStorage,owner,recording.id,job);
  if(pendingPart!==null)journal.setPendingDispatch(localStorage,owner,job,pendingPart);
  f.state.rows.sermon_transcripts.push({user_id:owner,recording_id:recording.id,current_job_id:job,status:'processing',part_count:2});
  f.state.rows.sermon_transcript_parts.push({user_id:owner,recording_id:recording.id,job_id:job,part_index:0,text:'synthetic prior result'});
  f.state.parts.add(job);f.state.objects.set(owner+'/'+job+'/part-0.m4a',new Blob(['generated']));
  if(saved)await storage.saveSermonTranscript({recordingId:recording.id,text:'saved before interruption',createdAt:'2026-12-14'});
  return job;
}
test('reopen with abandoned job closes exact artifacts without provider dispatch or original deletion',async t=>{
  const f=await fixture(t);await seedAbandoned(f);await f.render();
  await f.until(()=>f.button('Transcribe Sermon'));remoteClean(f);
  assert.deepEqual(journal.listRecovery(localStorage,owner),[]);
  assert.deepEqual(f.state.calls.invokes,[]);assert.equal(f.state.originals.size,3);
});
test('restart with saved transcript and failed cleanup shows saved text and retries cleanup only',async t=>{
  const f=await fixture(t);await seedAbandoned(f,{saved:true});f.state.cloudError=true;
  await f.render();await f.until(()=>f.button('Retry cleanup'));assert.ok(f.ready());
  assert.equal(journal.listRecovery(localStorage,owner).length,1);
  assert.ok(!f.button('Transcribe Sermon'));f.state.cloudError=false;
  await f.click('Retry cleanup');await f.until(()=>!f.button('Retry cleanup'));
  assert.equal((await storage.getSermonTranscript(f.records[0].id)).text,'saved before interruption');
  assert.deepEqual(f.state.calls.invokes,[]);remoteClean(f);
});
test('peer session cannot close abandoned owner job; original owner foreground recovery can',async t=>{
  const f=await fixture(t);const job=await seedAbandoned(f);
  await f.render(f.records[2],peer);
  const stopPeer=watchAudioCleanup(peer);await f.flush();stopPeer();
  assert.ok(f.state.parts.has(job));assert.equal(f.state.calls.deletes.length,0);
  assert.equal(journal.listRecovery(localStorage,owner).length,1);
  f.state.account=owner;const stop=watchAudioCleanup(owner);
  await f.until(()=>journal.listRecovery(localStorage,owner).length===0);stop();
  remoteClean(f);assert.deepEqual(f.state.calls.invokes,[]);
});
test('lost response after persisted part resumes without a duplicate Edge invocation or provider request',async t=>{
  const f=await fixture(t);f.state.loseAfterPart=0;await f.start();await f.until(()=>f.button('Try Again'));
  assert.equal(journal.listRecovery(localStorage,owner)[0].pendingPart,0);
  assert.deepEqual(f.state.calls.invokes,[0]);assert.deepEqual(f.state.calls.provider,[0]);
  await f.click('Try Again');await f.until(f.ready);
  assert.deepEqual(f.state.calls.invokes,[0,1]);assert.deepEqual(f.state.calls.provider,[0,1]);
  remoteClean(f);assert.equal(journal.listRecovery(localStorage,owner).length,0);
});
test('ambiguous transport failure never resends an unconfirmed part on retry',async t=>{
  const f=await fixture(t);f.state.loseBeforePart=0;await f.start();await f.until(()=>f.button('Try Again'));
  await f.click('Try Again');await f.until(()=>/previous transcription request could not be confirmed/.test(f.host.textContent));
  assert.deepEqual(f.state.calls.invokes,[0]);assert.deepEqual(f.state.calls.provider,[]);
  assert.equal(journal.listRecovery(localStorage,owner)[0].pendingPart,0);
  await f.click('Cancel');await f.until(()=>f.button('Transcribe Sermon'));
  remoteClean(f);assert.equal(journal.listRecovery(localStorage,owner).length,0);
});
test('journal persistence failure blocks preparation, rows and all requests',async t=>{
  const f=await fixture(t);
  const original=dom.window.Storage.prototype.setItem;
  dom.window.Storage.prototype.setItem=function(key,value){if(key.startsWith('solapath.transcriptionRecovery.'))throw Error('synthetic quota');return original.call(this,key,value);};
  try {
    await f.start();await f.until(()=>f.button('Retry cleanup'));
    assert.deepEqual(f.state.calls.invokes,[]);assert.equal(f.state.calls.prepare,0);
    assert.equal(f.state.rows.sermon_transcripts.length,0);
  } finally { dom.window.Storage.prototype.setItem=original; }
});
test('session loss immediately after local transcript persistence retains recovery intent until original owner returns',async t=>{
  const f=await fixture(t),put=IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put=function(value,...args){
    const result=put.call(this,value,...args);
    if(this.name==='transcripts')f.state.account=null;
    return result;
  };
  try { await f.start();await f.until(()=>f.button('Retry cleanup')); }
  finally { IDBObjectStore.prototype.put=put; }
  assert.ok(await storage.getSermonTranscript(f.records[0].id));
  assert.equal(journal.listRecovery(localStorage,owner).length,1);
  assert.deepEqual(f.state.calls.provider,[0,1]);await f.leave();await f.flush();
  f.state.account=owner;await f.render();await f.until(()=>f.ready()&&!f.button('Retry cleanup'));
  assert.equal(journal.listRecovery(localStorage,owner).length,0);
  assert.deepEqual(f.state.calls.invokes,[0,1]);remoteClean(f);
});
