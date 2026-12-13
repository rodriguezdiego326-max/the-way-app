import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const text=readFileSync('src/lib/sermonTranscription.ts','utf8').replaceAll('import.meta.env','({})');
const source=ts.transpileModule(text,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function fixture(current){
 const rows={sermon_transcripts:[{recording_id:'recording',current_job_id:current,user_id:'owner'}],sermon_transcript_parts:[{job_id:'old',user_id:'owner'},{job_id:'new',user_id:'owner'}]};
 const supabase={auth:{getSession:async()=>({data:{session:{user:{id:'owner'}}}})},storage:{from:()=>({})},from:table=>({delete:()=>{
  const filters=[];const q={eq:(key,value)=>{filters.push([key,value]);return q;},then:resolve=>{rows[table]=rows[table].filter(row=>!filters.every(([key,value])=>row[key]===value));return Promise.resolve(resolve({error:null}));}};return q;
 }})};
 const exports={};const require=name=>{
  if(name==='@/lib/transcriptionCleanupRetry')return{queueTerminalAudioCleanup:()=>{},retryTerminalAudioCleanup:async()=>{}};
  if(name==='@/lib/supabase')return{supabase};
  if(name==='@/lib/transcriptionTempCleanup')return{removeTemporaryCloudAudio:async()=>{}};
  if(name==='@/lib/sermonRecorderNative')return{sermonRecorderNative:{cancelTranscriptionUploads:async()=>({settled:true})}};
  if(name==='@/lib/sermonRecordingStore')return{};
  throw Error('Unexpected import '+name);
 };
 vm.runInNewContext(source,{exports,require,console,Error});
 return{rows,cancel:()=>exports.cancelTranscriptionJob({recordingId:'recording',jobId:'old',ownerId:'owner',token:null,parts:[],texts:[],cancelled:false})};
}
test('stale cancellation preserves replacement job and its part rows',async()=>{const f=fixture('new');await f.cancel();assert.deepEqual(f.rows.sermon_transcripts,[{recording_id:'recording',current_job_id:'new',user_id:'owner'}]);assert.deepEqual(f.rows.sermon_transcript_parts,[{job_id:'new',user_id:'owner'}]);});
test('current cancellation removes only its own job record and parts',async()=>{const f=fixture('old');await f.cancel();assert.deepEqual(f.rows.sermon_transcripts,[]);assert.deepEqual(f.rows.sermon_transcript_parts,[{job_id:'new',user_id:'owner'}]);});
