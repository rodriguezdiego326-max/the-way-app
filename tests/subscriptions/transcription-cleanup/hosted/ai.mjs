import {createClient} from '@supabase/supabase-js';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import {STAGING_PUBLISHABLE_KEY,ORIGIN} from '../../../../scripts/run-staging-expired-token-ci.mjs';
import {ACTORS,BUCKET} from './exercise.mjs';
const {OPENAI_API_KEY:key,SOLAPATH_STAGING_A17_PASSWORD_A:password}=process.env;
delete process.env.OPENAI_API_KEY;
delete process.env.SOLAPATH_STAGING_A17_PASSWORD_A;
const fixtures=[
 {lang:'en',job:'ea6d928b-e606-42af-970e-f6214ec4d8e1',expected:'we walk by faith and we love our neighbors',hash:'70fb33c9efa9c72b1ba68110ed398cade88b98c54c7f8522b07ca903afd987d6'},
 {lang:'es',job:'ea6d928b-e606-42af-970e-f6214ec4d8e2',expected:'caminamos por la fe y amamos a nuestros vecinos',hash:'74952bb742c0d149ac9c057d45935236eb2bb049162bd09f792b6cc8d1150130'}
];
const cutoff=Date.parse('2026-12-14T06:30:00Z');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const report={providerCalls:0,model:'gpt-transcribe',results:[],passed:false};
const sent=new Set();
const ok=r=>{if(r.error)throw Error('api:'+String(r.error.code??r.error.statusCode??'unknown'));return r.data;};
const jobs='a17_probe_jobs',parts='a17_probe_parts',relay='a17_ai_relay',edge='a17-synthetic-speech';
let c,store,stage='context',signed=false,active=false;
function validate(){
 assert.equal(process.env.GITHUB_REPOSITORY,'rodriguezdiego326-max/the-way-app');
 assert.equal(process.env.GITHUB_REF,'refs/heads/codex/a17-live-ai-check');
 assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
 assert.equal(ORIGIN,'https://axlfbhiedcrefyffmfvs.supabase.co');
 assert.ok(Date.now()<cutoff&&key?.length>20&&password?.length>=20);
 for(const f of fixtures){
  stage='fixture_'+f.lang;
  const path=process.env.RUNNER_TEMP+'/'+f.lang+'.m4a';
  f.bytes=readFileSync(path);
  f.seconds=Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',path],{encoding:'utf8',env:{PATH:'/usr/bin:/bin'}}));
  assert.ok(f.seconds>0&&f.seconds<=10&&f.bytes.length<65536&&hash(f.bytes)===f.hash);
  f.rec='test-'+f.job;
  f.folder=ACTORS.A+'/'+f.job;
  f.path=f.folder+'/part-0.m4a';
 }
 assert.ok(fixtures.reduce((sum,f)=>sum+Math.ceil(f.seconds/60)*0.0045,0)<1);
}
async function empty(f,includeRelay=true){
 assert.deepEqual(ok(await store.list(f.folder)),[]);
 for(const table of [jobs,parts])assert.deepEqual(ok(await c.from(table).select('id').eq('recording_id',f.rec)),[]);
 if(includeRelay)assert.deepEqual(ok(await c.from(relay).select('job').eq('job',f.job)),[]);
}
async function clear(f){
 ok(await c.from(jobs).delete().eq('recording_id',f.rec).eq('current_job_id',f.job));
 if(ok(await store.list(f.folder)).length)ok(await store.remove([f.path]));
 ok(await c.from(relay).delete().eq('job',f.job));
 await empty(f);
}
const normalize=s=>s.toLowerCase().normalize('NFC').replace(/[^\p{L}]+/gu,' ').trim();
async function dispatch(f,result){
 const row=ok(await c.from(relay).update({state:'claimed'}).eq('job',f.job).eq('state','pending').select('*').single());
 assert.equal(row.digest,f.hash);assert.equal(row.model,report.model);
 const audio=ok(await store.download(f.path));
 assert.ok(f.bytes.equals(Buffer.from(await audio.arrayBuffer())));
 const form=new FormData();
 form.append('model',report.model);form.append('response_format','json');form.append('file',audio,'part-0.m4a');
 assert.ok(Date.now()<cutoff&&fixtures.includes(f)&&!sent.has(f.job)&&sent.size<2);
 sent.add(f.job);report.providerCalls++;
 const response=await fetch('https://api.openai.com/v1/audio/transcriptions',{
  method:'POST',headers:{Authorization:'Bearer '+key},body:form,redirect:'error',signal:AbortSignal.timeout(23000)});
 result.providerStatus=response.status;
 const body=await response.json().catch(()=>null);
 if(!response.ok){
  result.providerError=['invalid_api_key','insufficient_quota','model_not_found','rate_limit_exceeded','unsupported_value','invalid_value','unsupported_parameter'].includes(body?.error?.code)?body.error.code:'request_failed';
  throw Error('provider');
 }
 assert.ok(typeof body?.text==='string'&&body.text.trim().length>0&&body.text.length<=500);
 result.phraseMatched=normalize(body.text)===f.expected;
 result.words=normalize(body.text).split(' ').length;
 ok(await c.from(relay).update({state:'done',result:body.text}).eq('job',f.job).eq('state','claimed').select('job').single());
 return body.text.trim();
}
async function runOne(f){
 const result={lang:f.lang,seconds:f.seconds};
 report.results.push(result);
 let stored,cleaned=false;
 const local=new Map();
 const api={auth:c.auth,storage:c.storage,from:name=>{
   assert.ok(['sermon_transcripts','sermon_transcript_parts'].includes(name));
   return c.from(name==='sermon_transcripts'?jobs:parts);
 },functions:{invoke:async(name,{body})=>{
   assert.equal(name,'transcribe-sermon-part');assert.equal(body.storagePath,f.path);
   let done=false;
   const request=c.functions.invoke(edge,{body}).then(async r=>{
    result.edgeStatus=r.error?.context?.status??r.response?.status??(r.data?200:0);
    if(r.error?.context?.json){
      const detail=await r.error.context.json().catch(()=>null);
      if(/^[a-z_]{1,40}$/.test(detail?.error))result.edgeError=detail.error;
    }
    done=true;return r;
   });
   try{
    for(let i=0;i<32&&!done;i++){
     const row=ok(await c.from(relay).select('state').eq('job',f.job).maybeSingle());
     if(row?.state==='pending'){
      const text=await dispatch(f,result);
      const response=await request;
      assert.equal(response.data?.text,text);
      assert.deepEqual(ok(await store.list(f.folder)),[]);
      const saved=ok(await c.from(parts).select('text').eq('job_id',f.job).single());
      assert.equal(saved.text,text);result.partAndRemovalVerified=true;
      return response;
     }
     await wait(550);
    }
    await request;throw Error('relay_timeout');
   }catch(e){
    await c.from(relay).update({state:'error'}).eq('job',f.job);
    await request.catch(()=>{});throw e;
   }
 }}};
 const modules={
  '@/lib/supabase':{supabase:api},
  '@/lib/sermonRecordingStore':{saveSermonTranscript:async t=>{stored=t.text;},deleteSermonTranscript:async()=>{stored=null;}},
  '@/lib/sermonRecorderNative':{sermonRecorderNative:{
   prepareTranscriptionParts:async()=>({token:'synthetic',parts:[{}]}),
   uploadTranscriptionPart:async({uploadUrl,partIndex})=>{
    assert.equal(uploadUrl,ORIGIN+'/storage/v1/object/'+BUCKET+'/'+f.path);assert.equal(partIndex,0);
    ok(await store.upload(f.path,f.bytes,{contentType:'audio/mp4',upsert:true}));
    result.uploaded=true;return {success:true};
   },cleanupTranscriptionParts:async()=>{cleaned=true;},
  }}
 };
 for(const name of ['transcriptionCleanupQueue','transcriptionTempCleanup','transcriptionCleanupRetry','sermonTranscription']){
  const src=readFileSync('src/lib/'+name+'.ts','utf8').replaceAll('import.meta.env','({VITE_SUPABASE_URL:"'+ORIGIN+'"})');
  const exports={};
  vm.runInNewContext(ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
    {exports,require:k=>modules[k],crypto:{randomUUID:()=>f.job},console:{warn(){},error(){}},Error,Response,setTimeout,
     localStorage:{getItem:k=>local.get(k)??null,setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)}});
  modules['@/lib/'+name]=exports;
 }
 const client=modules['@/lib/sermonTranscription'];
 const transcript=await client.runTranscriptionJob(client.createTranscriptionJob(f.rec),'synthetic.m4a',()=>{});
 assert.equal(stored,transcript.text);assert.ok(cleaned&&local.size===0&&result.partAndRemovalVerified);
 await empty(f,false);result.closed=true;
 ok(await c.from(relay).delete().eq('job',f.job));await empty(f);
}
try{
 validate();stage='auth';
 c=createClient(ORIGIN,STAGING_PUBLISHABLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:(url,options)=>{
   const u=new URL(url);assert.equal(u.origin,ORIGIN);
   assert.match(u.pathname,/^\/(auth\/v1\/(token|user|logout)$|rest\/v1\/a17_(probe_jobs|probe_parts|ai_relay)$|functions\/v1\/a17-synthetic-speech$|storage\/v1\/object\/(list\/)?sermon-transcription-temp(\/|$))/);
   return fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(u.pathname.startsWith('/functions/')?70000:12000)});
 }}});
 const user=ok(await c.auth.signInWithPassword({email:'solapath-qualification-v2-a17-a@example.invalid',password})).user;
 signed=true;assert.equal(user.id,ACTORS.A);assert.equal(ok(await c.auth.getUser()).user.id,ACTORS.A);
 stage='preflight';store=c.storage.from(BUCKET);
 for(const f of fixtures)await empty(f);
 active=true;
 for(const f of fixtures){stage=f.lang;await runOne(f);}
 stage='delayed';await wait(10000);for(const f of fixtures)await empty(f);
 report.delayedEmpty=true;
 report.passed=report.providerCalls===2&&report.results.every(r=>r.phraseMatched&&r.closed);
}catch(e){report.failedAt=stage;report.reason=/^api:[a-z0-9_]+$/i.test(e.message)?e.message:'check_failed';}
finally{
 if(active)for(const f of fixtures)try{await clear(f);}catch{report.cleanupFailure=true;report.passed=false;}
 if(signed)try{ok(await c.auth.signOut({scope:'local'}));report.signedOut=true;}catch{report.passed=false;}
 console.log('SOLAPATH_RESULT '+JSON.stringify(report));if(!report.passed)process.exitCode=1;
}
