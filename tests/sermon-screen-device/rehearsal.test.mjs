import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {JSDOM} from 'jsdom';
import {indexedDB,IDBObjectStore} from 'fake-indexeddb';
test('all eighteen device-screen scenarios rehearse with the exact browser driver and isolated boundaries',async()=>{
 const dom=new JSDOM('<div id="root"></div>',{url:'https://recorder.invalid'});
 for(const name of ['window','document','HTMLElement','Node','NodeFilter','MutationObserver'])Object.defineProperty(globalThis,name,{value:dom.window[name],configurable:true});
 Object.defineProperty(dom.window,'indexedDB',{value:indexedDB});globalThis.IDBObjectStore=IDBObjectStore;
 const files=new Set(),parts=new Set(),uploads=new Map();let hold=false,stopped=0;
 globalThis.__nativeRehearsal={
  probe:async options=>{
   const o=options||{};
   if(o.prepare){assert.equal(parts.size,0);for(const f of ['a.m4a','next.m4a','peer.m4a'])files.add(f);hold=false;stopped=0;}
   if(o.holdUploads!==undefined)hold=o.holdUploads;
   if(o.expected)assert.deepEqual([...files].sort(),[...o.expected].sort());
   if(o.finish){assert.equal(parts.size,0);files.clear();}
   return{originalsIntact:true,removed:!parts.has(o.token),temporaryFiles:parts.size,pendingUploads:uploads.size,stoppedUploads:stopped};
  },
  prepareTranscriptionParts:async({fileName,token=crypto.randomUUID()})=>{assert.ok(files.has(fileName));parts.add(token);return{token,parts:[{partIndex:0,startMs:0,endMs:363000,sizeBytes:2048},{partIndex:1,startMs:357000,endMs:390000,sizeBytes:2048}]};},
  uploadTranscriptionPart:async({jobId})=>{if(hold){await new Promise((_,reject)=>uploads.set(jobId,reject)).finally(()=>uploads.delete(jobId));}return{success:true,uploadedBytes:2048,httpStatus:200};},
  cancelTranscriptionUploads:async({jobId})=>{if(uploads.has(jobId)){stopped++;uploads.get(jobId)(Error('cancelled'));await Promise.resolve();}return{settled:true};},
  cleanupTranscriptionParts:async({token})=>{parts.delete(token);},
  deleteRecording:async({fileName})=>{files.delete(fileName);},
  playRecording:async()=>({loaded:true,playing:false,positionMs:0,durationMs:390000}),stopPlayback:async()=>{},playbackStatus:async()=>({loaded:true,playing:false,positionMs:0,durationMs:390000}),
 };
 const fake={
  '@capacitor/core':`export const Capacitor={getPlatform:()=> 'ios'};export const registerPlugin=()=>globalThis.__nativeRehearsal;`,
  '@capacitor/app':`export const App={addListener:async(_,fn)=>{globalThis.__flow.listeners.add(fn);return{remove:async()=>globalThis.__flow.listeners.delete(fn)};}};`,
 };
 const here='tests/sermon-screen-device/';const {resolve}=await import('node:path');
 const result=await build({stdin:{contents:`export {runCases} from './${here}suite.mjs';`,resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',tsconfig:'tsconfig.app.json',
  alias:{'@capacitor/share':resolve(here+'share-boundary.mjs'),'@/lib/supabase':resolve(here+'service-boundary.mjs'),'@/lib/sermonRecorderNative':resolve(here+'native-boundary.mjs'),'@/screens/SermonInsightsScreen':resolve(here+'excluded-screens.mjs'),'@/screens/SermonStudyScreen':resolve(here+'excluded-screens.mjs')},
  inject:[here+'storage-isolation.mjs',here+'clipboard-boundary.mjs'],
  define:{__SOURCE__:'"rehearsal"','process.env.NODE_ENV':'"production"','import.meta.env.VITE_SUPABASE_URL':'"https://recorder.invalid"','import.meta.env.VITE_SUPABASE_ANON_KEY':'"synthetic"'},
  plugins:[{name:'local-native-boundary',setup(b){b.onResolve({filter:/^@capacitor\/(core|app)$/},a=>({path:a.path,namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:fake[a.path]}));}}]});
 const dir=mkdtempSync(tmpdir()+'/screen-rehearsal-');writeFileSync(dir+'/suite.mjs',result.outputFiles[0].text);
 try{
  const {runCases}=await import(pathToFileURL(dir+'/suite.mjs').href);
  const passed=await runCases((n,name)=>console.log('SCENARIO',n+1,name));assert.equal(passed.length,18);
  assert.equal(files.size,0);assert.equal(parts.size,0);assert.equal(uploads.size,0);
 }finally{dom.window.close();rmSync(dir,{recursive:true,force:true});}
});
