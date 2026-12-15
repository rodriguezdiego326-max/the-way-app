import {test} from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const id=n=>'50000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),peer=id(2),record=id(3),capture=id(4),other=id(5);
const code=ts.transpileModule(readFileSync('src/lib/sermonDeletion.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
function fixture(){
 const state={account:owner,alive:true,events:[],intents:new Map(),audio:new Set([record+'.m4a',capture+'.m4a',other+'.m4a','unbound.m4a']),rows:new Map([[record,owner],[capture,owner],[other,peer]]),captureStatus:'unreadable',fail:null};
 const modules={
  '@/lib/supabase':{supabase:{auth:{getSession:async()=>({data:{session:state.account?{user:{id:state.account}}:null}})}}},
  '@/lib/sermonRecorderNative':{sermonRecorderNative:{inspectInterruptedRecording:async()=>({state:state.captureStatus}),deleteRecording:async({fileName})=>{state.events.push('audio:'+fileName);if(state.fail==='audio')throw Error('permission');state.audio.delete(fileName);if(state.fail==='switch-after-audio')state.account=peer;}}},
  '@/lib/sermonTranscription':{discardServerTranscript:async(r,o)=>{assert.equal(o,owner);assert.equal(r,record);state.events.push('remote');if(state.fail==='remote')throw Error('offline');}},
  '@/lib/transcriptionRecovery':{recoverRecording:async()=>{state.events.push('recover');return state.fail!=='recover';}},
  '@/lib/sermonRecordingStore':{
   listSermonCaptureIntents:async o=>o===owner&&state.rows.has(capture)?[{id:capture,profileId:owner,fileName:capture+'.m4a'}]:[],
   listSermonDeletions:async o=>[...state.intents.values()].filter(r=>r.profileId===o),
   beginSermonDeletion:async(o,r,kind)=>{if(state.rows.get(r)!==o)throw Error('owner mismatch');if(!state.intents.has(r))state.intents.set(r,{id:r,profileId:o,fileName:r+'.m4a',kind,remoteClosed:kind==='capture'});return {...state.intents.get(r)};},
   markSermonDeletionRemoteClosed:async r=>{state.events.push('mark');state.intents.get(r.id).remoteClosed=true;},
   completeSermonDeletion:async r=>{state.events.push('metadata');if(state.fail==='metadata')throw Error('quota');state.intents.delete(r.id);state.rows.delete(r.id);},
  }
 };
 const exports={};vm.runInNewContext(code,{exports,require:n=>modules[n],Set,Error});
 const run=(actor=owner,r=record,kind='recording',explicit=true,cancel,allowReadable=false)=>exports.continueSermonDeletion(actor,r,kind,()=>state.alive,cancel,explicit,allowReadable);
 return{state,run,recover:()=>exports.recoverSermonDeletions(owner,()=>state.alive)};
}
test('confirmed deletion closes remote before native deletion and metadata; peer and unbound audio stay',async()=>{
 const f=fixture();await f.run(owner,record,'recording',true,async()=>{f.state.events.push('cancel');assert.ok(f.state.intents.has(record));});
 assert.deepEqual(f.state.events,['cancel','recover','remote','mark','audio:'+record+'.m4a','metadata']);
 assert.ok(!f.state.rows.has(record));assert.ok(!f.state.audio.has(record+'.m4a'));assert.ok(f.state.audio.has(other+'.m4a'));assert.ok(f.state.audio.has('unbound.m4a'));
});
test('remote failure and uncertain cleanup preserve exact audio, durable intent, and recover only after same owner returns',async()=>{
 for(const phase of ['remote','recover']){
  const f=fixture();f.state.fail=phase;await assert.rejects(f.run());assert.ok(f.state.intents.has(record));assert.ok(f.state.audio.has(record+'.m4a'));
  f.state.account=peer;f.state.fail=null;assert.equal(await f.recover(),1);assert.ok(f.state.audio.has(record+'.m4a'));
  f.state.account=owner;assert.equal(await f.recover(),0);assert.ok(!f.state.audio.has(record+'.m4a'));
 }
});
test('native permission error, interrupted metadata transaction or account-switch after native deletion retry locally without repeating remote closure',async()=>{
 for(const phase of ['audio','metadata','switch-after-audio']){
  const f=fixture();f.state.fail=phase;await assert.rejects(f.run());assert.ok(f.state.intents.get(record).remoteClosed);assert.ok(f.state.rows.has(record));
  f.state.account=owner;f.state.fail=null;assert.equal(await f.recover(),0);assert.equal(f.state.events.filter(x=>x==='remote').length,1);assert.ok(!f.state.rows.has(record));
 }
});
test('recovery never invents a deletion; peer and signed-out requests cannot touch audio',async()=>{
 const f=fixture();await assert.rejects(f.run(owner,record,'recording',false));await assert.rejects(f.run(owner,other));f.state.account=null;await assert.rejects(f.run());assert.deepEqual(f.state.events,[]);assert.equal(f.state.audio.size,4);
});
test('explicit unresolved capture deletion avoids server calls; active/readable and peer candidates are refused',async()=>{
 for(const status of ['active','readable']){const f=fixture();f.state.captureStatus=status;await assert.rejects(f.run(owner,capture,'capture'));assert.equal(f.state.intents.size,0);}
 const f=fixture();await assert.rejects(f.run(owner,other,'capture'));await f.run(owner,capture,'capture');assert.deepEqual(f.state.events,['audio:'+capture+'.m4a','metadata']);assert.ok(f.state.audio.has(record+'.m4a'));assert.ok(f.state.audio.has(other+'.m4a'));
});
test('concurrent attempts cannot execute the same deletion twice',async()=>{
 const f=fixture();let finish;const gate=new Promise(r=>finish=r);const first=f.run(owner,record,'recording',true,()=>gate);await assert.rejects(f.run());finish();await first;assert.equal(f.state.events.filter(x=>x==='remote').length,1);
});

test('explicit confirmed readable-capture discard allows only the selected inactive owner original',async()=>{
 const f=fixture();f.state.captureStatus='readable';
 await f.run(owner,capture,'capture',true,undefined,true);
 assert.equal(f.state.audio.has(capture+'.m4a'),false);
 assert.equal(f.state.audio.has(record+'.m4a'),true);
 assert.equal(f.state.audio.has(other+'.m4a'),true);
 assert.equal(f.state.audio.has('unbound.m4a'),true);
 const active=fixture();active.state.captureStatus='active';
 await assert.rejects(active.run(owner,capture,'capture',true,undefined,true));
 assert.equal(active.state.audio.has(capture+'.m4a'),true);
});

test('unverified native capture state cannot create a discard intent or remove original bytes',async()=>{
 for(const status of ['unavailable','unexpected',undefined,null]){
  const f=fixture();f.state.captureStatus=status;
  await assert.rejects(f.run(owner,capture,'capture',true,undefined,true));
  assert.equal(f.state.intents.size,0);
  assert.deepEqual(f.state.events,[]);
  assert.ok(f.state.audio.has(capture+'.m4a'));
 }
});
