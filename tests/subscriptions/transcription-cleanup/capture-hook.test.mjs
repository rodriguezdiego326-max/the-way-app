import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
const require=createRequire(import.meta.url);
const dom=new JSDOM('<div id="root"></div>',{url:'https://offline.invalid'});
for(const name of ['window','document','HTMLElement','Node'])Object.defineProperty(globalThis,name,{value:dom.window[name],configurable:true});
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const {createElement,act}=await import('react');
const {createRoot}=await import('react-dom/client');
const mocks={
 '@/lib/sermonRecorderNative':'export const isSermonRecorderAvailable=()=>true;export const sermonRecorderNative=globalThis.__capture.native;',
 '@/lib/sermonRecordingStore':'export const isSermonAccountErasureActive=()=>false;export const beginSermonCapture=(...args)=>globalThis.__capture.begin(...args);export const finishSermonCapture=(...args)=>globalThis.__capture.commit(...args);export const beginSermonDeletion=(...args)=>globalThis.__capture.beginDelete(...args);export const completeSermonDeletion=(...args)=>globalThis.__capture.completeDelete(...args);export const forgetSermonCapture=(...args)=>globalThis.__capture.forget(...args);',
};
const bundle=await build({entryPoints:['src/hooks/useSermonRecorder.ts'],bundle:true,write:false,format:'esm',platform:'node',tsconfig:'tsconfig.app.json',plugins:[{name:'fixture',setup(b){
 b.onResolve({filter:/^react(?:\/|$)/},a=>({path:pathToFileURL(require.resolve(a.path)).href,external:true}));
 b.onResolve({filter:/^@\/lib\//},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:'fixture'}:undefined);
 b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:mocks[a.path]}));
}}]});
const idle={state:'idle',elapsedMs:0,interrupted:false,startedAt:''};
async function fixture(fn){
 let current=idle;const calls=[];let failIntent=false;let holdStart=null;let failDelete=false;let failNative=false;
 const state=globalThis.__capture={
  begin:async owner=>{calls.push(['intent',owner]);if(failIntent)throw Error('quota');return{id:'record',profileId:owner,fileName:'record.m4a',startedAt:'2026-12-14T00:00:00Z'};},
  commit:async(intent,ms)=>{calls.push(['commit',intent.profileId,intent.fileName,ms]);return{id:intent.id};},
  forget:async intent=>{calls.push(['forget',intent.profileId]);},
  beginDelete:async(owner,id,kind)=>{calls.push(['journal',owner,id,kind]);if(failDelete)throw Error('quota');return{id,profileId:owner,kind,fileName:'record.m4a',remoteClosed:true};},
  completeDelete:async intent=>calls.push(['completeDelete',intent.id]),
  native:{
   status:async()=>current,
   start:async({fileName})=>{calls.push(['start',fileName]);if(holdStart)await holdStart;current={state:'recording',fileName,elapsedMs:10,interrupted:false,startedAt:'now'};return current;},
   pause:async({fileName})=>{calls.push(['pause',fileName]);return current={...current,state:'paused'};},
   finish:async({fileName})=>{calls.push(['finish',fileName]);const interrupted=current.interrupted;current=idle;return{fileName,durationMs:1000,startedAt:'now',interrupted};},
   discard:async({fileName})=>{calls.push(['discard',fileName]);if(failNative)throw Error('native failure');current=idle;},
  },
 };
 // import fresh to bind mocks to this scenario
 const {useSermonRecorder}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text+'\n//'+Math.random()).toString('base64'));
 let hook;function Component(){hook=useSermonRecorder();return null;}
 const root=createRoot(document.getElementById('root'));
 try{
  await act(async()=>root.render(createElement(Component)));
  await act(async()=>hook.setOwner('owner'));
  await fn({get hook(){return hook;},calls,fail:()=>{failIntent=true;},hold:p=>{holdStart=p;},failDelete:()=>{failDelete=true;},failNative:()=>{failNative=true;},interrupt:()=>{current={...current,state:'interrupted',interrupted:true};}});
 }finally{await act(async()=>root.unmount());}
}
test('intent must commit before native start; peer cannot control previous owner recording',async()=>{
 await fixture(async f=>{
  await act(async()=>{assert.equal(await f.hook.start('owner'),true);});
  assert.deepEqual(f.calls,[['intent','owner'],['start','record.m4a']]);
  await act(async()=>{assert.equal(await f.hook.pause('peer'),false);});
  await act(async()=>f.hook.setOwner('peer'));
  assert.deepEqual(f.calls.slice(2),[['finish','record.m4a'],['commit','owner','record.m4a',1000]]);
  assert.equal(f.hook.snapshot.state,'idle');
 });
});
test('journal write failure prevents microphone start',async()=>{
 await fixture(async f=>{f.fail();await act(async()=>{assert.equal(await f.hook.start('owner'),false);});assert.deepEqual(f.calls,[['intent','owner']]);});
});
test('owner switch while native start pending finishes under original owner, never returns peer capture',async()=>{
 await fixture(async f=>{
  let resolve;f.hold(new Promise(r=>resolve=r));let pending;
  await act(async()=>{pending=f.hook.start('owner');await Promise.resolve();});
  await act(async()=>f.hook.setOwner('peer'));
  await act(async()=>{resolve();assert.equal(await pending,false);});
  assert.deepEqual(f.calls,[['intent','owner'],['start','record.m4a'],['finish','record.m4a'],['commit','owner','record.m4a',1000]]);
  assert.equal(f.hook.snapshot.state,'idle');
 });
});

test('confirmed discard journals before native deletion and commits afterward',async()=>fixture(async f=>{
 await act(async()=>{assert.equal(await f.hook.start('owner'),true);});
 await act(async()=>{assert.equal(await f.hook.discard('owner'),true);});
 assert.deepEqual(f.calls.slice(2),[['journal','owner','record','capture'],['discard','record.m4a'],['completeDelete','record']]);
}));
test('failed discard journal never removes the original',async()=>fixture(async f=>{
 await act(async()=>{await f.hook.start('owner');});f.failDelete();
 await act(async()=>{assert.equal(await f.hook.discard('owner'),false);});
 assert.deepEqual(f.calls.slice(2),[['journal','owner','record','capture']]);
}));
test('failed native discard retains the committed deletion intent',async()=>fixture(async f=>{
 await act(async()=>{await f.hook.start('owner');});f.failNative();
 await act(async()=>{assert.equal(await f.hook.discard('owner'),false);});
 assert.deepEqual(f.calls.slice(2),[['journal','owner','record','capture'],['discard','record.m4a']]);
}));
test('interrupted capture can be finished with the original owner and interruption flag',async()=>fixture(async f=>{
 await act(async()=>{await f.hook.start('owner');});f.interrupt();
 await act(async()=>{await new Promise(r=>setTimeout(r,600));});
 assert.equal(f.hook.snapshot.state,'interrupted');
 await act(async()=>{assert.deepEqual(await f.hook.finish('owner'),{recordingId:'record',interrupted:true});});
 assert.deepEqual(f.calls.slice(2),[['finish','record.m4a'],['commit','owner','record.m4a',1000]]);
}));
