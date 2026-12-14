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
const {SOLAPATH_STAGING_A17_PASSWORD_A:password}=process.env;

delete process.env.SOLAPATH_STAGING_A17_PASSWORD_A;
const fixtures=[
 {lang:'en',job:'ea6d928b-e606-42af-970e-f6214ec4d8e1',expected:'we walk by faith and we love our neighbors',hash:'70fb33c9efa9c72b1ba68110ed398cade88b98c54c7f8522b07ca903afd987d6'},
 {lang:'es',job:'ea6d928b-e606-42af-970e-f6214ec4d8e2',expected:'caminamos por la fe y amamos a nuestros vecinos',hash:'74952bb742c0d149ac9c057d45935236eb2bb049162bd09f792b6cc8d1150130'}
];
const cutoff=Date.parse(process.env.DIRECT_EXPIRY);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const report={confirmedProviderResponses:0,model:'gpt-transcribe',results:[],passed:false};

const ok=r=>{if(r.error)throw Error('api:'+String(r.error.code??r.error.statusCode??'unknown'));return r.data;};
const jobs='a17_probe_jobs',parts='a17_probe_parts',slots='a17_direct_slots',edge='a17-direct-speech';
let c,store,stage='context',signed=false,active=false;
function validate(){
 assert.equal(process.env.GITHUB_REPOSITORY,'rodriguezdiego326-max/the-way-app');
 assert.equal(process.env.GITHUB_REF,'refs/heads/codex/a17-direct-speech');
 assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
 assert.equal(ORIGIN,'https://axlfbhiedcrefyffmfvs.supabase.co');
 assert.ok(Date.now()<cutoff&&password?.length>=20);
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
async function empty(f,before=false){
 assert.deepEqual(ok(await store.list(f.folder)),[]);
 for(const table of [jobs,parts])assert.deepEqual(ok(await c.from(table).select('id').eq('recording_id',f.rec)),[]);
 assert.equal(ok(await c.from(slots).select('job').eq('job',f.job)).length,before?0:1);
}
async function clear(f){
 ok(await c.from(jobs).delete().eq('recording_id',f.rec).eq('current_job_id',f.job));
 if(ok(await store.list(f.folder)).length)ok(await store.remove([f.path]));
 assert.deepEqual(ok(await store.list(f.folder)),[]);
}
const normalize=s=>s.toLowerCase().normalize('NFC').replace(/[^\p{L}]+/gu,' ').trim();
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
   const response=await c.functions.invoke(edge,{body});
   result.edgeStatus=response.error?.context?.status??response.response?.status??(response.data?200:0);
   if(response.error)return response;
   const {text,providerStatus,reused}=response.data;
   assert.equal(providerStatus,200);assert.equal(reused,false);
   report.confirmedProviderResponses++;
   result.providerStatus=providerStatus;
   result.phraseMatched=normalize(text)===f.expected;
   result.words=normalize(text).split(' ').length;
   assert.deepEqual(ok(await store.list(f.folder)),[]);
   const saved=ok(await c.from(parts).select('text').eq('job_id',f.job).single());
   assert.equal(saved.text,text);result.partAndRemovalVerified=true;
   return response;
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

}
try{
 validate();stage='auth';
 c=createClient(ORIGIN,STAGING_PUBLISHABLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:(url,options)=>{
   const u=new URL(url);assert.equal(u.origin,ORIGIN);
   assert.match(u.pathname,/^\/(auth\/v1\/(token|user|logout)$|rest\/v1\/a17_(probe_jobs|probe_parts|direct_slots)$|functions\/v1\/a17-direct-speech$|storage\/v1\/object\/(list\/)?sermon-transcription-temp(\/|$))/);
   return fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(u.pathname.startsWith('/functions/')?70000:12000)});
 }}});
 const user=ok(await c.auth.signInWithPassword({email:'solapath-qualification-v2-a17-a@example.invalid',password})).user;
 signed=true;assert.equal(user.id,ACTORS.A);assert.equal(ok(await c.auth.getUser()).user.id,ACTORS.A);
 stage='preflight';store=c.storage.from(BUCKET);
 for(const f of fixtures)await empty(f,true);
 active=true;
 for(const f of fixtures){stage=f.lang;await runOne(f);}
 stage='delayed';await wait(10000);for(const f of fixtures)await empty(f);
 report.delayedEmpty=true;
 report.passed=report.confirmedProviderResponses===2&&report.results.every(r=>r.phraseMatched&&r.closed);
}catch(e){report.failedAt=stage;report.reason=/^api:[a-z0-9_]+$/i.test(e.message)?e.message:'check_failed';}
finally{
 if(active)for(const f of fixtures)try{await clear(f);}catch{report.cleanupFailure=true;report.passed=false;}
 if(signed)try{ok(await c.auth.signOut({scope:'local'}));report.signedOut=true;}catch{report.passed=false;}
 console.log('SOLAPATH_RESULT '+JSON.stringify(report));if(!report.passed)process.exitCode=1;
}
