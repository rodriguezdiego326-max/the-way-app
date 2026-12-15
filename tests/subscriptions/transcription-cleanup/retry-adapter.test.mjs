import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const compile=name=>ts.transpileModule(readFileSync('src/lib/'+name+'.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const owner='00000000-0000-4000-8000-000000000001',job='00000000-0000-4000-8000-000000000002';
function fixture(switchAfterList=false){
 const values=new Map();const localStorage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 let account=owner,files=['part-0.m4a'],removes=0;
 const modules={};for(const name of ['transcriptionCleanupQueue','transcriptionTempCleanup']){const exports={};vm.runInNewContext(compile(name),{exports,Map,Set,Error,JSON,Promise});modules['@/lib/'+name]=exports;}
 const supabase={auth:{getSession:async()=>({data:{session:{user:{id:account}}}})},storage:{from:()=>({list:async()=>{if(switchAfterList)account='peer';return{data:files.map(name=>({name})),error:null};},remove:async()=>{removes++;files=[];return{error:null};}})}};
 const exports={};vm.runInNewContext(compile('transcriptionCleanupRetry'),{exports,localStorage,require:name=>name==='@/lib/supabase'?{supabase}:modules[name],Error});
 return{api:exports,values,removes:()=>removes};
}
test('storage adapter rechecks owner between listing and removal',async()=>{const f=fixture(true);f.api.queueTerminalAudioCleanup(owner,job);await assert.rejects(f.api.retryTerminalAudioCleanup(owner),/account changed/);assert.equal(f.removes(),0);assert.equal(f.values.size,1);});
test('storage adapter clears intent only after owner-scoped deletion and empty confirmation',async()=>{const f=fixture();f.api.queueTerminalAudioCleanup(owner,job);await f.api.retryTerminalAudioCleanup(owner);assert.equal(f.removes(),1);assert.equal(f.values.size,0);});

test('direct cancellation and failure cleanup stop on account switch after listing', async () => {
  const f = fixture(true);
  await assert.rejects(f.api.removeCloudAudio(owner, job), /account changed/);
  assert.equal(f.removes(), 0);
  assert.equal(f.values.size, 0);
});

function lifecycle(platform = 'ios') {
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), {visibilityState: 'hidden'});
  const registrations = [], retries = [];
  const App = {addListener(name, callback) {
    assert.equal(name, 'appStateChange');
    return new Promise(resolve => {
      const entry = {callback, removed: false, finish: () => resolve({remove: async () => { entry.removed = true; }})};
      registrations.push(entry);
    });
  }};
  const modules = {
    '@capacitor/app': {App},
    '@capacitor/core': {Capacitor: {getPlatform: () => platform}},
    '@/lib/transcriptionRecovery': {recoverAbandonedJobs: async () => {}},
    '@/lib/transcriptionCleanupRetry': {retryTerminalAudioCleanup: async id => { retries.push(id); }},
  };
  const exports = {};
  vm.runInNewContext(compile('watchAudioCleanup'), {exports, window, document, require: name => modules[name]});
  return {watch: exports.watchAudioCleanup, window, document, registrations, retries};
}

test('iOS activation retries even without a visibility change, backgrounding does not', async () => {
  const f = lifecycle();
  const stop = f.watch(owner);
  const entry = f.registrations[0];
  entry.finish();
  entry.callback({isActive: false});
  assert.deepEqual(f.retries, [owner]);
  entry.callback({isActive: true});
  assert.deepEqual(f.retries, [owner, owner]);
  stop();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(entry.removed, true);
});

test('late iOS registration and stale callbacks cannot restart the previous account', async () => {
  const f = lifecycle();
  f.watch(owner)();
  const stop = f.watch('peer');
  const [old, current] = f.registrations;
  old.callback({isActive: true});
  old.finish();
  current.finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(old.removed, true);
  assert.equal(current.removed, false);
  f.window.dispatchEvent(new Event('online'));
  current.callback({isActive: true});
  stop();
  f.window.dispatchEvent(new Event('online'));
  assert.deepEqual(f.retries, [owner, 'peer', 'peer', 'peer']);
});

test('web retains online and visible retries without registering native listeners', () => {
  const f = lifecycle('web');
  const stop = f.watch(owner);
  assert.equal(f.registrations.length, 0);
  f.document.dispatchEvent(new Event('visibilitychange'));
  f.window.dispatchEvent(new Event('online'));
  f.document.visibilityState = 'visible';
  f.document.dispatchEvent(new Event('visibilitychange'));
  stop();
  f.document.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual(f.retries, [owner, owner, owner]);
});
