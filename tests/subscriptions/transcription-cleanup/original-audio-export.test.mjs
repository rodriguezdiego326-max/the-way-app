import {test} from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=ts.transpileModule(readFileSync('src/lib/originalAudioExport.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const owner='50000000-0000-4000-8000-000000000011',peer='50000000-0000-4000-8000-000000000012',id='50000000-0000-4000-8000-000000000001',token='60000000-0000-4000-8000-000000000001';
const uri='file:///sandbox/Caches/SermonAudioExports/solapath-audio-'+token+'.m4a';
function fixture(){
 const state={owner,calls:[],file:id+'.m4a',prepared:{uri,sizeBytes:100},share:async()=>{},clean:async()=>{},native:true};
 const modules={
  '@capacitor/share':{Share:{share:async o=>{state.calls.push(['share',o]);await state.share()}}},
  '@/lib/supabase':{supabase:{auth:{getUser:async()=>({data:{user:state.owner?{id:state.owner}:null}}),onAuthStateChange:fn=>{state.change=actor=>{state.owner=actor;fn('SIGNED_OUT',actor?{user:{id:actor}}:null)};return{data:{subscription:{unsubscribe(){}}}}}}}},
  '@/lib/sermonRecorderNative':{isSermonRecorderAvailable:()=>state.native,sermonRecorderNative:{
   prepareOriginalAudioExport:async o=>{state.calls.push(['prepare',o]);return state.prepare?await state.prepare():state.prepared},
   cleanupOriginalAudioExport:async o=>{state.calls.push(['cleanup',o]);await state.clean()},
  }},
  '@/lib/sermonRecordingStore':{readOwnedAudioExportBinding:async (a,b)=>{assert.equal(a,owner);assert.equal(b,id);return state.binding?state.binding():state.file}},
 };
 const exports={};vm.runInNewContext(source,{exports,require:name=>modules[name],crypto:{randomUUID:()=>token},AbortController,URL,Error,Number});
 return {state,run:signal=>exports.shareOriginalAudio(owner,id,signal)};
}
const kinds=s=>s.calls.map(c=>c[0]);
test('exact selected original is shared once and staged copy always removed',async()=>{const {state,run}=fixture();assert.equal(await run(),'completed');assert.deepEqual(kinds(state),['prepare','share','cleanup']);assert.equal(state.calls[0][1].fileName,id+'.m4a');assert.equal(state.calls[1][1].files[0],uri);assert.equal(state.calls[2][1].token,token);});
test('wrong account, unavailable platform and aborted screen do not touch audio',async()=>{for(const type of ['peer','native','abort']){const {state,run}=fixture();const c=new AbortController();if(type==='peer')state.owner=peer;if(type==='native')state.native=false;if(type==='abort')c.abort();await assert.rejects(run(c.signal),/unavailable/);assert.deepEqual(state.calls,[]);}});
test('account change mid-copy prevents share and removes temporary copy',async()=>{const {state,run}=fixture();state.prepare=async()=>{state.change(peer);return state.prepared};await assert.rejects(run(),/unavailable/);assert.deepEqual(kinds(state),['prepare','cleanup']);});
test('changed recording binding or pending deletion after copying prevents share',async()=>{for(const mode of ['change','delete']){const {state,run}=fixture();state.prepare=async()=>{state.binding=()=>{if(mode==='delete')throw Error('private detail');return 'other.m4a'};return state.prepared};await assert.rejects(run(),/unavailable/);assert.deepEqual(kinds(state),['prepare','cleanup']);}});
test('invalid file URI and oversized result fail closed',async()=>{for(const bad of [{uri:uri.replace('SermonAudioExports','other')},{uri:uri.replace('Caches','%2e%2e/Caches')},{uri:'https://example.invalid/a'},{sizeBytes:250*1024*1024+1},{sizeBytes:0}]){const {state,run}=fixture();Object.assign(state.prepared,bad);await assert.rejects(run(),/unavailable/);assert.deepEqual(kinds(state),['prepare','cleanup']);}});
test('failed prepare and canceled native sharing clean up without leaking errors',async()=>{const a=fixture();a.state.prepare=async()=>{throw Error('private path')};await assert.rejects(a.run(),/unavailable/);assert.deepEqual(kinds(a.state),['prepare','cleanup']);const b=fixture();b.state.share=async()=>{throw Error('Share canceled')};assert.equal(await b.run(),'cancelled');assert.deepEqual(kinds(b.state),['prepare','share','cleanup']);});
test('double click blocked and share file survives until native promise settles even after signout',async()=>{const {state,run}=fixture();const started=Promise.withResolvers(),end=Promise.withResolvers();state.share=async()=>{started.resolve();await end.promise};const first=run();await started.promise;await assert.rejects(run(),/unavailable/);state.change(null);assert.deepEqual(kinds(state),['prepare','share']);end.resolve();await assert.rejects(first,/unavailable/);assert.deepEqual(kinds(state),['prepare','share','cleanup']);});
test('cleanup failure is distinct and releases process lock for retry',async()=>{const {state,run}=fixture();state.clean=async()=>{throw Error('private path')};await assert.rejects(run(),/cleanup_failed/);state.clean=async()=>{};assert.equal(await run(),'completed');});
