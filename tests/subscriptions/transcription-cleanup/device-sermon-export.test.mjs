import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import {readFileSync} from 'node:fs';

const id=n=>'50000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1), peer=id(2), time='2026-12-14T23:00:00Z';
const source=ts.transpileModule(readFileSync('src/lib/deviceSermonExport.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const helper={};
vm.runInNewContext(ts.transpileModule(readFileSync('src/lib/sameLogin.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:helper,atob});
function fixture(){
 const state={actor:owner,deliveries:[],reads:0,closed:0,users:0};
 const row={meta:{id:id(3),profileId:owner,fileName:'private-file.m4a',title:'Owner title',preacher:null,serviceName:'Evening',startedAt:time,createdAt:time,durationMs:390000,secret:'PRIVATE_META'},transcript:{recordingId:id(3),text:'Owner transcript',createdAt:time,secret:'SECRET_TOKEN'},insights:{recordingId:id(3),transcriptFingerprint:'FINGERPRINT',language:'en',createdAt:time,insights:{summary:'Owner summary',mainPoints:[{title:'Point',summary:'Explain',secret:'SECRET_NESTED'}],scriptureReferences:[{reference:'John 1:1',context:'Context',confidence:'explicit'}],applicationTakeaways:['Apply'],reflectionQuestions:['Reflect'],limitations:[],generatedAt:time,modelVersion:'v1'}}};
 const snapshot={recordings:[row],captures:[{id:id(4),profileId:owner,fileName:id(4)+'.m4a',startedAt:time}]};
 const modules={
  './sameLogin':helper,
  '@/lib/supabase':{supabase:{auth:{getSession:async()=>({data:{session:state.actor?{user:{id:state.actor},access_token:state.token??'fixture'}:null}}),getUser:async()=>{state.users++;return{data:{user:state.actor?{id:state.actor}:null}};},onAuthStateChange:fn=>{state.listener=fn;return{data:{subscription:{unsubscribe:()=>state.closed++}}};}}}},
  '@/lib/sermonRecordingStore':{readOwnedSermonSnapshot:async who=>{assert.equal(who,owner);state.reads++;await state.onRead?.();return snapshot;}},
  '@/lib/dataExportFile':{deliverDataExport:async(payload,phase,signal,beforeShare)=>{if(state.onDeliver)await state.onDeliver(signal);await beforeShare();if(signal.aborted)throw Error('cancelled');state.deliveries.push(payload);return 'completed';}},
 };
 const exports={};vm.runInNewContext(source,{exports,require:k=>modules[k],AbortController,TextEncoder,Date,Set,JSON,setTimeout,clearTimeout});
 const change=who=>{state.actor=who;state.listener?.('SIGNED_IN',who?{user:{id:who}}:null);};
 return{state,row,snapshot,change,share:(signal)=>exports.shareDeviceSermonExport(owner,()=>{},signal)};
}
test('explicit export allows only current owner metadata, transcript and projected insights without paths, secrets or audio',async()=>{
 const f=fixture();assert.equal(await f.share(),'completed');assert.equal(f.state.users,2);assert.equal(f.state.closed,1);
 const payload=JSON.parse(JSON.stringify(f.state.deliveries[0]));
 assert.equal(payload.export_manifest.original_audio_included,false);assert.equal(payload.export_manifest.other_devices_included,false);
 assert.equal(payload.recordings[0].transcript.text,'Owner transcript');assert.equal(payload.recordings[0].insights.summary,'Owner summary');
 assert.deepEqual(payload.pending_captures,[{recording_id:id(4),started_at:time,status:'unresolved_capture_intent'}]);
 assert.doesNotMatch(JSON.stringify(payload),/private-file|\.m4a|PRIVATE_META|SECRET_TOKEN|FINGERPRINT|SECRET_NESTED|fileName|profileId/);
});
test('wrong owner, signed-out, or already aborted never reads device records',async()=>{
 for(const mode of ['peer','signedout','abort']){
  const f=fixture(),c=new AbortController();if(mode==='peer')f.change(peer);if(mode==='signedout')f.change(null);if(mode==='abort')c.abort();
  await assert.rejects(f.share(c.signal),/device_recording_export_unavailable/);assert.equal(f.state.reads,0);assert.equal(f.state.deliveries.length,0);
 }
});
test('account switch, signout, or caller cancellation during read returns no file',async()=>{
 for(const mode of ['peer','signedout','abort']){
  const f=fixture(),c=new AbortController();f.state.onRead=()=>mode==='abort'?c.abort():f.change(mode==='peer'?peer:null);
  await assert.rejects(f.share(c.signal),/device_recording_export_unavailable/);assert.equal(f.state.deliveries.length,0);assert.equal(f.state.closed,1);
 }
});
test('switch while share preparation is in flight cancels delivery',async()=>{
 const f=fixture();f.state.onDeliver=signal=>{f.change(peer);assert.equal(signal.aborted,true);};
 await assert.rejects(f.share(),/device_recording_export_unavailable/);assert.equal(f.state.deliveries.length,0);assert.equal(f.state.closed,1);
});
test('mismatched owner/child, invalid capture identity, duplicate or malformed content fail closed',async()=>{
 for(const change of [f=>f.row.meta.profileId=peer,f=>f.row.transcript.recordingId=id(7),f=>f.row.insights.recordingId=id(7),
  f=>f.snapshot.captures[0].profileId=peer,f=>f.snapshot.captures[0].fileName='foreign.m4a',f=>f.snapshot.recordings.push(f.row),
  f=>f.row.meta.durationMs=-1,f=>f.row.insights.insights.scriptureReferences[0].confidence='unknown',f=>f.row.transcript.text={secret:'x'}]){
  const f=fixture();change(f);await assert.rejects(f.share(),/device_recording_export_unavailable/);assert.equal(f.state.deliveries.length,0);
 }
});
test('oversized output is rejected rather than silently truncated',async()=>{
 const f=fixture();f.row.transcript.text='x'.repeat(26*1024*1024);
 await assert.rejects(f.share(),/device_recording_export_unavailable/);assert.equal(f.state.deliveries.length,0);
});

test('recording handoff rejects an unannounced replacement credential even for the original account',async()=>{
 const f=fixture();
 f.state.onDeliver=()=>{f.state.token='new-login'};
 await assert.rejects(f.share(),/device_recording_export_unavailable/);
 assert.equal(f.state.deliveries.length,0);
 assert.equal(f.state.closed,1);
 f.state.onDeliver=null;
 assert.equal(await f.share(),'completed');
 assert.equal(f.state.deliveries.length,1);
});
