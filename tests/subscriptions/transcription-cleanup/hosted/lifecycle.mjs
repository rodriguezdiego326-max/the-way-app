// One bounded staging run. No service key, real provider, microphone or device data.
import {createClient} from '@supabase/supabase-js';
import {createHash} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import {STAGING_PUBLISHABLE_KEY,ORIGIN} from '../../../../scripts/run-staging-expired-token-ci.mjs';
import {ACTORS,BUCKET} from './exercise.mjs';
const tone=Buffer.from(readFileSync(new URL('tone.b64',import.meta.url),'utf8'),'base64');
const keys=[1,2,3,4].map(i=>'5a8f749b-67f5-4d6f-bbe4-4c7f0461130'+i);
const clients={}, report={checks:[],signedOut:0,provider:'simulated',liveStorage:true,liveDatabase:true,passed:false};
let stage='context',active=false;
const tables={sermon_transcripts:'a17_probe_jobs',sermon_transcript_parts:'a17_probe_parts'};
const owner=i=>i===3?'B':'A';
const folder=i=>ACTORS[owner(i)]+'/'+keys[i];
const object=(i,n=0)=>folder(i)+'/part-'+n+'.m4a';
const store=a=>clients[a].storage.from(BUCKET);
const ok=r=>{if(r.error)throw Error('api:'+String(r.error.code??r.error.statusCode??'unknown'));return r.data;};
const list=async(a,i)=>ok(await store(a).list(folder(i))).map(x=>x.name).sort();
const rows=async(a,t,i)=>ok(await clients[a].from(t).select('*').eq('recording_id','test-'+keys[i]));
const check=label=>report.checks.push(label);
async function empty(i){
 const a=owner(i);
 assert.deepEqual(await list(a,i),[]);
 for(const t of Object.values(tables))assert.deepEqual(await rows(a,t,i),[]);
}
async function clear(i){
 const a=owner(i);
 ok(await clients[a].from(tables.sermon_transcripts).delete().eq('recording_id','test-'+keys[i]).eq('current_job_id',keys[i]));
 const names=await list(a,i);
 if(names.length)ok(await store(a).remove(names.map(n=>folder(i)+'/'+n)));
 await empty(i);
}
async function upload(a,i,n=0){
 return store(a).upload(object(i,n),tone,{contentType:'audio/mp4',upsert:true});
}
function compile(path){
 return ts.transpileModule(readFileSync(path,'utf8').replaceAll('import.meta.env','({VITE_SUPABASE_URL:"'+ORIGIN+'"})'),
 {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
}
function scenario(i){
 const c=clients.A;
 const state={sent:[],saved:[],responses:[],cleaned:0,uploads:[]};
 const globals={console:{warn(){},error(){}},Request,Response,AbortSignal,FormData,Error,setTimeout,crypto:{randomUUID:()=>keys[i]}};
 const api={auth:c.auth,storage:c.storage,from:t=>{assert.ok(Object.hasOwn(tables,t));return c.from(tables[t]);}};
 let handler;
 const mockProvider=async(url,{body})=>{
  assert.equal(url,'https://api.openai.com/v1/audio/transcriptions');
  const file=body.get('file');
  assert.ok(tone.equals(Buffer.from(await file.arrayBuffer())));
  const n=Number(file.name.match(/^part-([01])\.m4a$/)[1]);
  state.sent.push(n);
  if(i===1&&state.sent.length===2)return new Response(null,{status:503});
  if(i===2)await state.cancel();
  const text=i===0?['Caminamos por la fe','por la fe hoy']:['We walk by faith','walk by faith today'];
  assert.equal(body.get('prompt'),n?text[0]:null);
  return Response.json({text:text[n]});
 };
 vm.runInNewContext(compile('supabase/functions/transcribe-sermon-part/index.ts'),{
  ...globals,exports:{},require:()=>({createClient:()=>api}),fetch:mockProvider,
  Deno:{serve:fn=>{handler=fn;},env:{get:()=> 'synthetic'}}});
 api.functions={invoke:async(name,{body})=>{
  assert.equal(name,'transcribe-sermon-part');
  const token=ok(await c.auth.getSession()).session.access_token;
  const response=await handler(new Request('https://local.invalid',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(body)}));
  state.responses.push(response.status);
  if(!response.ok)return {error:{context:response}};
  return {data:await response.json()};
 }};
 const local=new Map();
 const modules={
  '@/lib/supabase':{supabase:api},
  '@/lib/sermonRecordingStore':{saveSermonTranscript:async t=>state.saved.push(t.text),deleteSermonTranscript:async()=>state.saved.pop()},
  '@/lib/sermonRecorderNative':{sermonRecorderNative:{
   prepareTranscriptionParts:async()=>({token:'fixture',parts:[{},{}]}),
   uploadTranscriptionPart:async({uploadUrl,partIndex})=>{
    assert.equal(uploadUrl,ORIGIN+'/storage/v1/object/'+BUCKET+'/'+object(i,partIndex));
    ok(await upload('A',i,partIndex));state.uploads.push(partIndex);
    if(i===0&&partIndex===0){
      assert.deepEqual(await list('B',i),[]);
      assert.deepEqual(await rows('B',tables.sermon_transcripts,i),[]);
      assert.ok((await store('B').download(object(i))).error);
      assert.deepEqual(ok(await clients.B.from(tables.sermon_transcripts).delete().eq('recording_id','test-'+keys[i]).select('id')),[]);
      check('peer_isolated');
    }
    return {success:true};
   },
   cancelTranscriptionUploads:async()=>({settled:true}),
   cleanupTranscriptionParts:async()=>{state.cleaned++;},
  }},
 };
 for(const name of ['transcriptionCleanupQueue','transcriptionTempCleanup','transcriptionCleanupRetry','sermonTranscription']){
  const exports={};
  vm.runInNewContext(compile('src/lib/'+name+'.ts'),{...globals,exports,require:key=>modules[key],
   localStorage:{getItem:k=>local.get(k)??null,setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)}});
  modules['@/lib/'+name]=exports;
 }
 const client=modules['@/lib/sermonTranscription'],job=client.createTranscriptionJob('test-'+keys[i]);
 return Object.assign(state,{run:()=>client.runTranscriptionJob(job,'tone.m4a',()=>{}),
  cancel:()=>client.cancelTranscriptionJob(job),closed:async()=>{await empty(i);assert.equal(local.size,0);assert.equal(state.cleaned,1);}});
}
async function run(){
 assert.equal(process.env.GITHUB_REPOSITORY,'rodriguezdiego326-max/the-way-app');
 assert.equal(process.env.GITHUB_REF,'refs/heads/codex/a17-staging-lifecycle');
 assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
 assert.equal(ORIGIN,'https://axlfbhiedcrefyffmfvs.supabase.co');
 assert.ok(Date.now()<Date.parse('2026-12-14T05:56:00Z'));
 assert.equal(createHash('sha256').update(tone).digest('hex'),'b74551d1ede43c165af1402f80a0c513d3b6f4a65476850ec9c7ffa078aa513c');
 for(const a of ['A','B']){
  stage='auth_'+a;
  const name='SOLAPATH_STAGING_A17_PASSWORD_'+a,password=process.env[name];delete process.env[name];assert.ok(password?.length>=20);
  const c=createClient(ORIGIN,STAGING_PUBLISHABLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:(url,options)=>{
   const u=new URL(url);assert.equal(u.origin,ORIGIN);
   assert.match(u.pathname,/^\/(auth\/v1\/(token|user|logout)$|rest\/v1\/a17_probe_(jobs|parts)$|storage\/v1\/object\/(list\/)?sermon-transcription-temp(\/|$))/);
   return fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(12000)});
  }}});
  const result=ok(await c.auth.signInWithPassword({email:'solapath-qualification-v2-a17-'+a.toLowerCase()+'@example.invalid',password}));
  clients[a]=c;assert.equal(result.user.id,ACTORS[a]);assert.equal(ok(await c.auth.getUser()).user.id,ACTORS[a]);
 }
 stage='empty';for(let i=0;i<4;i++)await empty(i);
 check('empty_before');active=true;
 stage='peer_control';
 ok(await clients.B.from(tables.sermon_transcripts).insert({user_id:ACTORS.B,recording_id:'test-'+keys[3],current_job_id:keys[3],status:'processing',part_count:1}));
 ok(await upload('B',3));
 stage='spanish';
 const es=scenario(0);assert.equal((await es.run()).text,'Caminamos por la fe hoy');
 assert.deepEqual(es.sent,[0,1]);assert.deepEqual(es.responses,[200,200]);await es.closed();check('spanish_completion');
 stage='failure';
 const en=scenario(1);await assert.rejects(en.run(),{stage:'provider_failed'});
 assert.deepEqual(await list('A',1),[]);
 assert.equal((await rows('A',tables.sermon_transcripts,1))[0].status,'failed');
 assert.equal((await rows('A',tables.sermon_transcript_parts,1)).length,1);
 assert.deepEqual(await rows('B',tables.sermon_transcript_parts,1),[]);
 check('failure_cleanup_and_peer_hidden');
 stage='retry';assert.equal((await en.run()).text,'We walk by faith today');
 assert.deepEqual(en.uploads,[0,1,1]);assert.deepEqual(en.sent,[0,1,1]);await en.closed();check('english_retry_only_missing');
 stage='cancel';const stop=scenario(2);await assert.rejects(stop.run());
 assert.deepEqual(stop.responses,[409]);assert.deepEqual(stop.sent,[0]);assert.deepEqual(stop.saved,[]);await stop.closed();check('cancel_in_flight');
 stage='late_write';const denied=await upload('A',2);
 assert.ok(denied.error&&(/row.level security|unauthorized|forbidden/i.test(denied.error.message)||String(denied.error.statusCode)==='403'));
 check('late_write_denied');
 stage='delayed';await wait(10000);
 for(let i=0;i<3;i++)await empty(i);
 assert.deepEqual(await list('B',3),['part-0.m4a']);
 assert.ok(tone.equals(Buffer.from(await ok(await store('B').download(object(3))).arrayBuffer())));
 check('delayed_empty_peer_bytes_intact');
}
try{await run();report.passed=true;}
catch(e){report.failedAt=stage;report.reason=/^api:[a-z0-9_]+$/i.test(e.message)?e.message:'check_failed';}
finally{
 if(active){
  for(let i=0;i<4;i++)try{await clear(i);}catch{report.passed=false;report.cleanupFailure=true;}
  if(!report.cleanupFailure)check('final_sweep');
 }
 for(const c of Object.values(clients))try{ok(await c.auth.signOut({scope:'local'}));report.signedOut++;}catch{report.passed=false;}
 console.log(JSON.stringify(report));if(!report.passed||report.signedOut!==2)process.exitCode=1;
}
