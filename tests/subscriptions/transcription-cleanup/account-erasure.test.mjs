// Shipping device coordinator, deletion saga, recovery journal, and real
// IndexedDB transactions. Every native/auth/cloud effect is a synthetic adapter.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {IDBFactory} from 'fake-indexeddb';
const id=n=>'50000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),peer=id(2),a=id(3),b=id(4),c=id(5),orphan=id(6),job=id(7),orphanJob=id(8);
const token='synthetic-owner-token';
const mocks={
 '@/lib/supabase':`export const supabase=globalThis.__erase.api;`,
 '@/lib/sermonRecorderNative':`export const isSermonRecorderAvailable=()=>globalThis.__erase.nativeAvailable;export const sermonRecorderNative=globalThis.__erase.native;`,
 '@/lib/sermonTranscription':`export const discardServerTranscript=(...a)=>globalThis.__erase.discard(...a);export const cancelTranscriptionJob=(...a)=>globalThis.__erase.cancel(...a);`,
 '@capacitor/share':`export const Share={share:async()=>{throw Error('No OS share in fixture')}};`,
};
const bundle=await build({stdin:{contents:`export * as store from './src/lib/sermonRecordingStore.ts';export * as recovery from './src/lib/transcriptionRecovery.ts';export * as journal from './src/lib/transcriptionRecoveryJournal.ts';export * as terminal from './src/lib/transcriptionCleanupQueue.ts';export * from './src/lib/sermonAccountErasure.ts';`,resolveDir:process.cwd()},tsconfig:'tsconfig.app.json',bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'synthetic-erasure',setup(b){b.onResolve({filter:/.*/},args=>Object.hasOwn(mocks,args.path)?{path:args.path,namespace:'mock'}:undefined);b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path]}));}}]});
let sequence=0;
async function fixture(){
 const storage=new Map();globalThis.indexedDB=new IDBFactory();
 globalThis.localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 const state={objects:new Set(),session:{user:{id:owner},access_token:token},listener:null,events:[],files:new Set(),nativeAvailable:true,fail:null,captureState:'readable',afterNative:null};
 state.api={auth:{getSession:async()=>({data:{session:state.session},error:null}),onAuthStateChange:fn=>{state.listener=fn;return{data:{subscription:{unsubscribe(){state.listener=null;}}}}}}};
 state.api.storage={from:name=>{assert.equal(name,'sermon-transcription-temp');return {
  list:async path=>({data:[...state.objects].filter(k=>k.startsWith(path+'/')).map(k=>({name:k.slice(path.length+1)}))}),
  remove:async paths=>{state.events.push(['terminal',...paths]);if(state.fail==='terminal')return {error:Error('synthetic storage failure')};for(const p of paths){assert.ok(p.startsWith(owner+'/'));state.objects.delete(p);}return {}},
 };}};
 state.move=(who,access=token)=>{state.session=who?{user:{id:who},access_token:access}:null;state.listener?.('SIGNED_IN',state.session);};
 state.native={
  inspectInterruptedRecording:async({fileName})=>{state.events.push(['inspect',fileName]);return{state:state.captureState}},
  deleteRecording:async({fileName})=>{state.events.push(['audio',fileName]);if(state.fail==='native')throw Error('private native path');state.files.delete(fileName);await state.afterNative?.();},
  cleanupAbandonedOriginalAudioExports:async()=>{state.events.push(['sweep']);if(state.fail==='sweep')throw Error('private cache');},
 };
 state.discard=async(record,who)=>{assert.equal(who,owner);state.events.push(['remote',record]);if(state.fail==='remote')throw Error('private remote');};
 state.cancel=async j=>{assert.equal(j.ownerId,owner);state.events.push(['job',j.recordingId,j.jobId]);return state.fail!=='job';};
 globalThis.__erase=state;
 const mod=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64')+'#'+sequence++);
 const create=async(who,record,save=true)=>{const cap=await mod.store.beginSermonCapture(who,record);state.files.add(cap.fileName);if(save){await mod.store.finishSermonCapture(cap,390000);await mod.store.saveSermonTranscript({recordingId:record,text:'generated '+record,createdAt:cap.startedAt});}return cap;};
 await create(owner,a);await create(owner,b,false);await create(peer,c);state.files.add(orphan+'.m4a');
 const close=async()=>{state.events.push(['account']);return{ok:true};};
 const run=(end=close)=>mod.withSermonAccountErasure(owner,token,end);
 return {state,mod,run,create,storage};
}
const events=s=>s.events.map(e=>e[0]);
test('account deletion stages all owner rows, closes owner job orphans, deletes exact recordings and readable interrupted capture, leaves peer/unbound files',async()=>{
 const f=await fixture(),{state,mod}=f;
 mod.journal.rememberRecovery(localStorage,owner,a,job);mod.journal.rememberRecovery(localStorage,owner,orphan,orphanJob);
 mod.journal.rememberRecovery(localStorage,peer,c,id(9));await f.run();
 assert.deepEqual(events(state),['inspect','job','job','remote','audio','audio','sweep','account']);
 assert.deepEqual([...state.files].sort(),[c+'.m4a',orphan+'.m4a'].sort());
 assert.equal(await mod.store.getSermonRecording(a),null);assert.equal(await mod.store.getSermonTranscript(a),null);
 assert.equal((await mod.store.listSermonCaptureIntents(owner)).length,0);assert.equal((await mod.store.listSermonDeletions(owner)).length,0);
 assert.ok(await mod.store.getSermonRecording(c));assert.ok(await mod.store.getSermonTranscript(c));
 assert.equal(mod.journal.listRecovery(localStorage,owner).length,0);assert.equal(mod.journal.listRecovery(localStorage,peer).length,1);
 await assert.rejects(mod.store.beginSermonCapture(owner,id(10)),/erasure/);
});
test('active or unsupported capture, wrong session, or mismatched token cannot stage or delete',async()=>{
 for(const type of ['active','unsupported','peer','token']){
  const f=await fixture();if(type==='active')f.state.captureState='active';if(type==='unsupported')f.state.nativeAvailable=false;
  if(type==='peer')f.state.move(peer);if(type==='token')f.state.move(owner,'different');
  await assert.rejects(f.run(),/device_recording_erasure_incomplete/);
  assert.equal((await f.mod.store.listSermonDeletions(owner)).length,0);
  assert.equal(f.state.files.size,4);assert.ok(!events(f.state).includes('audio'));assert.ok(!events(f.state).includes('account'));
 }
});
test('failed remote cleanup, active durable job, and native IO failure block server closure; same owner retry uses saved journal',async()=>{
 for(const phase of ['remote','job','native']){
  const f=await fixture();if(phase==='job'){const work={recordingId:a,jobId:job};f.mod.recovery.beginDurableJob(work,owner);f.work=work;}
  else f.state.fail=phase;
  await assert.rejects(f.run(),/device_recording_erasure_incomplete/);assert.equal((await f.mod.store.listSermonDeletions(owner)).length,2);
  assert.ok(f.state.files.has(a+'.m4a'));assert.ok(!events(f.state).includes('account'));
  if(phase==='job')f.mod.recovery.releaseDurableJob(f.work,false);
  f.state.fail=null;await f.run();
  assert.equal(events(f.state).filter(x=>x==='account').length,1);
  if(phase==='native')assert.equal(events(f.state).filter(x=>x==='remote').length,1);
 }
});
test('session switch after native deletion preserves journal; peer cannot resume; same-owner retry is idempotent',async()=>{
 const f=await fixture();f.state.afterNative=async()=>f.state.move(peer);
 await assert.rejects(f.run(),/device_recording_erasure_incomplete/);
 assert.ok(!f.state.files.has(a+'.m4a'));assert.ok(f.state.files.has(b+'.m4a'));
 assert.equal((await f.mod.store.listSermonDeletions(owner)).length,2);
 await assert.rejects(f.run(),/device_recording_erasure_incomplete/);
 f.state.afterNative=null;f.state.move(owner);await f.run();
 assert.equal(events(f.state).filter(x=>x==='remote').length,1);
 assert.ok(f.state.files.has(c+'.m4a'));
});
test('temporary cache failure blocks closure even after device rows are removed, retry does not erase originals twice',async()=>{
 const f=await fixture();f.state.fail='sweep';await assert.rejects(f.run(),/device_recording_erasure_incomplete/);
 assert.equal((await f.mod.store.listSermonRecordings(owner)).length,0);assert.ok(!events(f.state).includes('account'));
 f.state.fail=null;await f.run();assert.equal(events(f.state).filter(x=>x==='audio').length,2);
});
test('concurrent account erasure and new owner capture, audio export binding and transcription are blocked through remote closure',async()=>{
 const f=await fixture();let entered=Promise.withResolvers(),done=Promise.withResolvers();
 const pending=f.run(async()=>{entered.resolve();await done.promise;return{ok:false};});await entered.promise;
 await assert.rejects(f.run(),/device_recording_erasure_incomplete/);
 await assert.rejects(f.mod.store.beginSermonCapture(owner,id(10)),/erasure/);
 await assert.rejects(f.mod.store.readOwnedAudioExportBinding(owner,a),/erasure/);
 assert.throws(()=>f.mod.recovery.beginDurableJob({recordingId:a,jobId:job},owner),/erasure/);
 await f.create(peer,id(11));done.resolve();assert.deepEqual(await pending,{ok:false});
 await f.create(owner,id(12));assert.ok(await f.mod.store.getSermonRecording(id(12)));
});
test('ambiguous filename aliases roll back the entire owner plan before any erase effects',async()=>{
 const f=await fixture();
 await new Promise((resolve,reject)=>{const req=indexedDB.open('solapath-sermon-assistant',5);req.onsuccess=()=>{const db=req.result,tx=db.transaction('recordings','readwrite');tx.objectStore('recordings').put({id:id(11),profileId:peer,fileName:b.toUpperCase()+'.M4A',startedAt:'2026-12-14',durationMs:1});tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>reject(tx.error)};req.onerror=()=>reject(req.error)});
 await assert.rejects(f.run(),/device_recording_erasure_incomplete/);assert.equal((await f.mod.store.listSermonDeletions(owner)).length,0);
 assert.ok(!events(f.state).includes('audio'));assert.ok(!events(f.state).includes('remote'));
});
test('legacy owner blob is erased by exact ID; ownerless child and peer blob remain untouched',async()=>{
 const f=await fixture(),legacy=id(20),foreign=id(21),unbound=id(22);
 await new Promise((resolve,reject)=>{const req=indexedDB.open('solapath-sermon-assistant',5);req.onsuccess=()=>{const db=req.result,tx=db.transaction(['recordings','audio','transcripts'],'readwrite');for(const [record,who] of [[legacy,owner],[foreign,peer]]){tx.objectStore('recordings').put({id:record,profileId:who,fileName:null,startedAt:'2026-12-14',durationMs:1});tx.objectStore('audio').put(new Blob(['generated']),record);}tx.objectStore('audio').put(new Blob(['unbound fixture']),unbound);tx.objectStore('transcripts').put({recordingId:unbound,text:'unbound fixture'});tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>reject(tx.error)};req.onerror=()=>reject(req.error)});
 await f.run();
 const keys=await new Promise((resolve,reject)=>{const req=indexedDB.open('solapath-sermon-assistant',5);req.onsuccess=()=>{const db=req.result,tx=db.transaction('audio','readonly'),r=tx.objectStore('audio').getAllKeys();r.onsuccess=()=>{resolve(r.result);db.close()};r.onerror=()=>reject(r.error)};req.onerror=()=>reject(req.error)});
 assert.deepEqual(keys.sort(),[foreign,unbound].sort());
 assert.equal((await f.mod.store.getSermonRecording(foreign)).legacyBlob.size,9);
 assert.ok(await f.mod.store.getSermonTranscript(unbound));
 assert.ok(!f.state.events.some(e=>e[0]==='audio'&&e[1]===legacy+'.m4a'));
});
test('corrupt owner recovery journal refuses remote account closure and never silently clears it',async()=>{
 const f=await fixture(),key='solapath.transcriptionRecovery.v1.'+owner;
 localStorage.setItem(key,'corrupt fixture');await assert.rejects(f.run(),/device_recording_erasure_incomplete/);
 assert.equal(localStorage.getItem(key),'corrupt fixture');assert.equal((await f.mod.store.listSermonDeletions(owner)).length,0);
 assert.ok(!events(f.state).includes('audio'));assert.ok(!events(f.state).includes('account'));
});

test('owner terminal cleanup queue drains exact job prefixes before account closure; failure is retryable',async()=>{
 const f=await fixture(),terminalJob=id(31),peerJob=id(32),ownPath=owner+'/'+terminalJob+'/part-0.m4a',peerPath=peer+'/'+peerJob+'/part-0.m4a';
 f.mod.terminal.rememberTerminalCleanup(localStorage,owner,terminalJob);f.mod.terminal.rememberTerminalCleanup(localStorage,peer,peerJob);
 f.state.objects.add(ownPath);f.state.objects.add(peerPath);f.state.fail='terminal';
 await assert.rejects(f.run(),/device_recording_erasure_incomplete/);
 assert.equal(f.mod.terminal.exportCleanupQueue(localStorage,owner).length,1);assert.ok(!events(f.state).includes('account'));
 assert.ok(f.state.files.has(a+'.m4a'));f.state.fail=null;await f.run();
 assert.ok(!f.state.objects.has(ownPath));assert.ok(f.state.objects.has(peerPath));
 assert.equal(f.mod.terminal.exportCleanupQueue(localStorage,owner).length,0);assert.equal(f.mod.terminal.exportCleanupQueue(localStorage,peer).length,1);
});
