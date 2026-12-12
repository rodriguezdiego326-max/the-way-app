import {test,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

let state,deliverDataExport;
beforeEach(async()=>{
 state=globalThis.__exportDevice={calls:[],write:null,stat:null,share:null};
 const mocks={
  '@capacitor/core':'export const Capacitor={isNativePlatform:()=>true};',
  '@capacitor/filesystem':`const s=globalThis.__exportDevice;export const Directory={Cache:'CACHE'};export const Encoding={UTF8:'utf8'};export const Filesystem={writeFile:async options=>{s.calls.push('write');return s.write?s.write(options):{uri:'local-fixture.json'};},stat:async()=>{s.calls.push('stat');return s.stat?s.stat():{};}};`,
  '@capacitor/share':`const s=globalThis.__exportDevice;export const Share={share:async()=>{s.calls.push('share');if(s.share)return s.share();}};`,
 };
 const bundle=await build({entryPoints:['src/lib/dataExportFile.ts'],bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'offline-device',setup(b){
  b.onResolve({filter:/^@capacitor\//},a=>({path:a.path,namespace:'mock'}));
  b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path]}));
 }}]});
 ({deliverDataExport}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64')+'#'+Math.random()));
});
test('ordinary native delivery verifies the file before sharing',async()=>{
 const phases=[];assert.equal(await deliverDataExport({profile:[]},p=>phases.push(p)),'completed');
 assert.deepEqual(state.calls,['write','stat','share']);assert.deepEqual(phases,['file','share']);
});
test('pre-cancelled delivery performs no file or share operation',async()=>{
 const c=new AbortController();c.abort();await assert.rejects(()=>deliverDataExport({},()=>{},c.signal));assert.deepEqual(state.calls,[]);
});
for(const step of ['write','stat'])test('cancellation during '+step+' prevents opening the share sheet',async()=>{
 const c=new AbortController();state[step]=()=>{c.abort();return {uri:'local-fixture.json'};};
 await assert.rejects(()=>deliverDataExport({},()=>{},c.signal));assert.ok(!state.calls.includes('share'));
});
test('cancellation at the share phase still prevents sharing',async()=>{
 const c=new AbortController();await assert.rejects(()=>deliverDataExport({},p=>{if(p==='share')c.abort();},c.signal));
 assert.deepEqual(state.calls,['write','stat']);
});
test('device failures return fixed safe messages',async()=>{
 state.write=()=>{throw Error('OFFLINE_PRIVATE_DEVICE_SENTINEL');};
 await assert.rejects(()=>deliverDataExport({},()=>{}),error=>{
  assert.equal(error.message,'We could not prepare the file on this device. Please try again.');return true;
 });assert.deepEqual(state.calls,['write']);
});
test('user cancellation keeps the existing cancelled result',async()=>{
 state.share=()=>{throw Error('cancelled');};assert.equal(await deliverDataExport({},()=>{}),'cancelled');
});
test('overlapping exports use separate cache files even if a cancelled write completes late',async()=>{
 const paths=[];let finish;
 state.write=options=>{
  paths.push(options.path);
  return paths.length===1?new Promise(resolve=>{finish=()=>resolve({uri:options.path});}):{uri:options.path};
 };
 const c=new AbortController();const old=deliverDataExport({profile:['synthetic A']},()=>{},c.signal);
 const rejection=assert.rejects(()=>old);c.abort();
 assert.equal(await deliverDataExport({profile:['synthetic B']},()=>{}),'completed');
 finish();await rejection;
 assert.equal(paths.length,2);assert.notEqual(paths[0],paths[1]);
 for(const path of paths)assert.match(path,/^solapath-data-export-\d{4}-\d{2}-\d{2}-[0-9a-f]{32}\.json$/);
 assert.equal(state.calls.filter(x=>x==='share').length,1);
});
