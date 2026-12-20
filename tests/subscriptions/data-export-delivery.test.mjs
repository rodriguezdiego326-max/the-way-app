import {test,beforeEach,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

let state,deliverDataExport,cleanupDataExportCache,initNative;
const oldName='solapath-data-export-2026-12-11.json';
const anotherName='solapath-data-export-2026-12-11-'+ 'a'.repeat(32)+'.json';
const PRIVATE='OFFLINE_PRIVATE_DEVICE_SENTINEL';
const missing=()=>Object.assign(Error(PRIVATE),{code:'OS-PLUG-FILE-0008'});
const settle=()=>new Promise(resolve=>setImmediate(resolve));
beforeEach(async()=>{
 state=globalThis.__exportDevice={calls:[],files:new Map(),native:true,write:null,stat:null,share:null,remove:null,read:null,listeners:{}};
 const mocks={
  '@capacitor/core':'const s=globalThis.__exportDevice;export const Capacitor={isNativePlatform:()=>s.native,getPlatform:()=>"ios"};export const registerPlugin=()=>({cleanupAbandonedOriginalAudioExports:async()=>{s.audioSweeps=(s.audioSweeps||0)+1}});',
  '@capacitor/filesystem':`const s=globalThis.__exportDevice;export const Directory={Cache:'CACHE'};export const Encoding={UTF8:'utf8'};
  export const Filesystem={
   writeFile:async o=>{s.calls.push(['write',o]);s.files.set(o.path,{name:o.path,type:'file',uri:'file:///cache/'+o.path,data:o.data,size:new TextEncoder().encode(o.data).byteLength});return s.write?s.write(o):{uri:'file:///cache/'+o.path};},
   readFile:async o=>{s.calls.push(['verify',o]);return {data:s.files.get(o.path).data};},
   stat:async o=>{s.calls.push(['stat',o]);return s.stat?s.stat(o):s.files.get(o.path);},
   readdir:async o=>{s.calls.push(['read',o]);return s.read?s.read(o):{files:[...s.files.values()]};},
   deleteFile:async o=>{s.calls.push(['delete',o]);if(s.remove)await s.remove(o);s.files.delete(o.path);}
  };`,
  '@capacitor/share':`const s=globalThis.__exportDevice;export const Share={share:async o=>{s.calls.push(['share',o]);if(s.share)return s.share(o);return {activityType:'offline-fixture'};}};`,
  '@capacitor/app':`const s=globalThis.__exportDevice;export const App={addListener:async(n,f)=>{s.listeners[n]=f;return{remove:async()=>{delete s.listeners[n]}}}};`,
  '@capacitor/status-bar':'export const StatusBar={setStyle:async()=>{},setBackgroundColor:async()=>{},setOverlaysWebView:async()=>{}};export const Style={Dark:"dark"};',
  '@capacitor/splash-screen':'export const SplashScreen={hide:async()=>{}};',
  '@capacitor/keyboard':'export const Keyboard={setResizeMode:async()=>{}};',
 };
 const bundle=await build({stdin:{contents:"export * from './src/lib/dataExportFile.ts';export * from './src/lib/nativeInit.ts';",resolveDir:process.cwd()},
  tsconfig:'tsconfig.app.json',bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'offline-device',setup(b){
   b.onResolve({filter:/^@capacitor\//},a=>({path:a.path,namespace:'mock'}));
   b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path]}));
  }}]});
 ({deliverDataExport,cleanupDataExportCache,initNative}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64')+'#'+Math.random()));
});
afterEach(()=>{delete globalThis.document;});
const steps=()=>state.calls.map(([name])=>name);
const files=()=>[...state.files.keys()];
const add=(name,type='file')=>state.files.set(name,{name,type});
const safe=e=>{assert.ok(!String(e).includes(PRIVATE));assert.equal(e.cause,undefined);return true;};

test('native delivery verifies before sharing and removes its source before resolving',async()=>{
 const phases=[];assert.equal(await deliverDataExport({profile:[]},p=>phases.push(p)),'completed');
 assert.deepEqual(steps(),['read','write','stat','verify','share','delete']);assert.deepEqual(phases,['file','share']);assert.deepEqual(files(),[]);
 for(const [name,o] of state.calls)if(name!=='share')assert.equal(o.directory,'CACHE');
});
test('pre-cancelled delivery performs no file or share operation',async()=>{
 const c=new AbortController();c.abort();await assert.rejects(()=>deliverDataExport({},()=>{},c.signal));assert.deepEqual(state.calls,[]);
});
for(const step of ['write','stat'])test('cancellation during '+step+' removes the source without sharing',async()=>{
 const c=new AbortController();state[step]=()=>{c.abort();return {uri:'file:///cache/fixture.json'};};
 await assert.rejects(()=>deliverDataExport({},()=>{},c.signal),safe);assert.ok(!steps().includes('share'));assert.deepEqual(files(),[]);
});
test('cancellation at the share phase cleans the file without opening sharing',async()=>{
 const c=new AbortController();await assert.rejects(()=>deliverDataExport({},p=>{if(p==='share')c.abort();},c.signal));
 assert.deepEqual(steps(),['read','write','stat','verify','delete']);assert.deepEqual(files(),[]);
});
for(const step of ['write','stat','share'])test(step+' failure is sanitized and still removes any partial cache file',async()=>{
 state[step]=()=>{throw Error(PRIVATE);};await assert.rejects(()=>deliverDataExport({},()=>{}),safe);
 assert.deepEqual(files(),[]);assert.equal(steps().at(-1),'delete');
});
for(const message of ['Share canceled','Share cancelled'])test('documented '+message+' removes its file and permits retry',async()=>{
 state.share=()=>{throw Error(message);};assert.equal(await deliverDataExport({},()=>{}),'cancelled');assert.deepEqual(files(),[]);
 state.share=null;assert.equal(await deliverDataExport({},()=>{}),'completed');assert.deepEqual(files(),[]);
});
test('a generic message containing cancel is not misclassified as user cancellation',async()=>{
 state.share=()=>{throw Error('Unable to cancel operation '+PRIVATE);};await assert.rejects(()=>deliverDataExport({},()=>{}),safe);
});
test('overlapping cancelled writes have separate files and never remove the newer active share',async()=>{
 const paths=[];let finish,shareFinish;
 state.write=o=>{paths.push(o.path);return paths.length===1?new Promise(resolve=>{finish=()=>resolve({uri:'file:///cache/'+o.path});}):{uri:'file:///cache/'+o.path};};
 const c=new AbortController();const old=deliverDataExport({profile:['synthetic A']},()=>{},c.signal);
 const rejection=assert.rejects(()=>old);await settle();c.abort();
 state.share=()=>new Promise(resolve=>{shareFinish=resolve;});
 const next=deliverDataExport({profile:['synthetic B']},()=>{});await settle();
 assert.equal(paths.length,2);assert.notEqual(paths[0],paths[1]);
 finish();await rejection;
 assert.deepEqual(files(),[paths[1]]);await cleanupDataExportCache();assert.deepEqual(files(),[paths[1]]);
 shareFinish();assert.equal(await next,'completed');assert.deepEqual(files(),[]);
 for(const path of paths)assert.match(path,/^solapath-data-export-\d{4}-\d{2}-\d{2}-[0-9a-f]{32}\.json$/);
 assert.equal(steps().filter(x=>x==='share').length,1);
});
test('signout during an open share defers cleanup until settlement and never reports completed',async()=>{
 let finish;state.share=()=>new Promise(resolve=>{finish=resolve;});const c=new AbortController();
 const task=deliverDataExport({},()=>{},c.signal);const rejected=assert.rejects(()=>task,safe);await settle();
 c.abort();await cleanupDataExportCache();assert.equal(files().length,1);assert.ok(!steps().includes('delete'));
 finish();await rejected;assert.deepEqual(files(),[]);
});
test('cold cleanup removes only exact legacy/new root filenames, without reading file contents or recursing',async()=>{
 const preserved=['recording.m4a','sermon-transcription-temp','solapath-data-export-2026-12-11-secret.json',
  '../'+oldName,'folder/'+oldName,oldName+'.bak','https://example.invalid/'+oldName];
 add(oldName);add(anotherName);for(const name of preserved)add(name);
 const directory='solapath-data-export-2026-12-10.json';add(directory,'directory');
 await cleanupDataExportCache();assert.deepEqual(files(),[...preserved,directory]);
 assert.deepEqual(steps(),['read','delete','delete']);
});
test('launch and foreground retry stale cleanup, while background leaves an active operation alone',async()=>{
 add(oldName);await initNative();await settle();assert.deepEqual(files(),[]);assert.equal(state.audioSweeps,1);
 add(anotherName);state.listeners.appStateChange({isActive:false});await settle();assert.deepEqual(files(),[anotherName]);assert.equal(state.audioSweeps,1);
 state.listeners.appStateChange({isActive:true});await settle();assert.deepEqual(files(),[]);assert.equal(state.audioSweeps,2);
});
test('startup cleanup failure does not log raw diagnostics and next delivery fails closed before writing',async()=>{
 const logs=[];const warn=console.warn;console.warn=(...items)=>logs.push(items);
 try{
  state.read=()=>{throw Error(PRIVATE);};await initNative();await settle();
  await assert.rejects(()=>deliverDataExport({},()=>{}),safe);assert.ok(!steps().includes('write'));assert.deepEqual(logs,[]);
 }finally{console.warn=warn;}
});
test('failed removal is visible, retains only its own file and blocks subsequent delivery until cleanup succeeds',async()=>{
 state.remove=()=>{throw Error(PRIVATE);};await assert.rejects(()=>deliverDataExport({},()=>{}),safe);
 assert.equal(files().length,1);const writes=steps().filter(x=>x==='write').length;
 await assert.rejects(()=>deliverDataExport({},()=>{}),safe);assert.equal(steps().filter(x=>x==='write').length,writes);
 state.remove=null;assert.equal(await deliverDataExport({},()=>{}),'completed');assert.deepEqual(files(),[]);
});
test('only the documented missing-file code makes removal idempotent',async()=>{
 add(oldName);state.remove=o=>{state.files.delete(o.path);throw missing();};await cleanupDataExportCache();assert.deepEqual(files(),[]);
 add(oldName);state.remove=()=>{throw Object.assign(Error('file does not exist'),{code:'OS-PLUG-FILE-0013'});};
 await assert.rejects(()=>cleanupDataExportCache(),safe);
});
test('concurrent cleanup sweeps serialize and do not double-delete files',async()=>{
 add(oldName);add(anotherName);await Promise.all([cleanupDataExportCache(),cleanupDataExportCache()]);
 assert.equal(steps().filter(x=>x==='delete').length,2);assert.deepEqual(files(),[]);
});
test('malformed cache listing fails closed without any write',async()=>{
 state.read=()=>({files:null});await assert.rejects(()=>deliverDataExport({},()=>{}),safe);assert.deepEqual(steps(),['read']);
});
for(const fail of [false,true])test('web object URL is revoked '+(fail?'even on download failure':'after initiating download')+' and uses no native files',async()=>{
 state.native=false;const revoked=[];const revoke=URL.revokeObjectURL;
 URL.revokeObjectURL=url=>revoked.push(url);
 globalThis.document={createElement:()=>({click(){if(fail)throw Error('offline web failure');}})};
 try{
  if(fail)await assert.rejects(()=>deliverDataExport({},()=>{}));else assert.equal(await deliverDataExport({},()=>{}),'completed');
  await cleanupDataExportCache();await initNative();assert.equal(revoked.length,1);assert.deepEqual(state.calls,[]);
 }finally{URL.revokeObjectURL=revoke;}
});
test('web object URL is revoked if link creation fails before download starts',async()=>{
 state.native=false;const revoked=[];const revoke=URL.revokeObjectURL;
 URL.revokeObjectURL=url=>revoked.push(url);
 globalThis.document={createElement(){throw Error('offline document failure');}};
 try{await assert.rejects(()=>deliverDataExport({},()=>{}));assert.equal(revoked.length,1);assert.deepEqual(state.calls,[]);}
 finally{URL.revokeObjectURL=revoke;}
});

// Real v8 collector output, exercised through the existing native delivery boundary.
test('combined preference export serializes exactly, cancels, retries and clears cache',async()=>{
 const {fixtureFor,CONFIG}=await import('./communication-preferences/app-fixture.mjs');
 const f=fixtureFor();try{
  await f.login();const value=await f.collect(CONFIG.actorIds.A);
  state.share=()=>{throw Error('Share canceled');};
  assert.equal(await deliverDataExport(value,()=>{}),'cancelled');assert.deepEqual(files(),[]);
  state.share=null;assert.equal(await deliverDataExport(value,()=>{}),'completed');
  const writes=state.calls.filter(([name])=>name==='write');assert.equal(writes.length,2);
  for(const [,o] of writes)assert.deepEqual(JSON.parse(o.data),value);
  assert.notEqual(writes[0][1].path,writes[1][1].path);assert.deepEqual(files(),[]);
 }finally{await f.client.auth.signOut({scope:'local'});}
});

// Real v9 collector output, exercised through the existing native delivery boundary.
test('combined email history export serializes exactly, cancels, retries and clears cache',async()=>{
 const {fixtureFor,CONFIG}=await import('./email-history/app-fixture.mjs');
 const f=fixtureFor();try{
  await f.login();const value=await f.collect(CONFIG.actorIds.A);
  state.share=()=>{throw Error('Share canceled');};
  assert.equal(await deliverDataExport(value,()=>{}),'cancelled');assert.deepEqual(files(),[]);
  state.share=null;assert.equal(await deliverDataExport(value,()=>{}),'completed');
  const writes=state.calls.filter(([name])=>name==='write');assert.equal(writes.length,2);
  for(const [,o] of writes)assert.deepEqual(JSON.parse(o.data),value);
  assert.notEqual(writes[0][1].path,writes[1][1].path);assert.deepEqual(files(),[]);
 }finally{await f.client.auth.signOut({scope:'local'});}
});
