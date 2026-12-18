// Synthetic bytes only. Exercise the release client and the installed Supabase
// serializer against an injected transport, never an actual bucket or provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createClient } from '@supabase/supabase-js';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1), other=id(2), recording=id(3), job=id(4), alternate=id(5);
const folder=owner+'/'+job, bucket='sermon-transcription-temp';
const key='solapath.transcriptionRecovery.v1.'+owner;
const queue='solapath.transcriptionCleanup.v1.'+owner;
const digest=data=>createHash('sha256').update(data).digest('hex');

const code=await build({
 stdin:{contents:['transcriptionRecovery','transcriptionCleanupQueue','transcriptionRecoveryJournal',
  'transcriptionCleanupRetry','sermonTranscription'].map(n=>"export * from './src/lib/"+n+".ts'").join(';'),resolveDir:process.cwd()},
 write:false,bundle:true,format:'esm',platform:'node',define:{'import.meta.env':'{}'},
 plugins:[{name:'audio-fixtures',setup(b){
  const stubs={
   supabase:'export const supabase=f.client',
   sermonRecorderNative:'export const sermonRecorderNative=f.native',
   sermonRecordingStore:'export const isSermonAccountErasureActive=()=>false,saveSermonTranscript=f.unexpected,deleteSermonTranscript=f.unexpected',
  };
  b.onResolve({filter:/^@\/lib\//},a=>{
   const n=a.path.slice(6);
   return stubs[n]?{path:n,namespace:'fixture'}:{path:join(process.cwd(),'src/lib',n+'.ts')};
  });
  b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:'const f=globalThis.__audio;'+stubs[a.path]}));
 }}]
});
const restart=()=>import('data:text/javascript;base64,'+Buffer.from(code.outputFiles[0].text).toString('base64')+'#'+crypto.randomUUID());

async function setup(t,count=3){
 const root=mkdtempSync(join(tmpdir(),'solapath-recovery-'));
 const original=join(root,'recording.m4a'),parts=join(root,'parts');
 const bytes=Buffer.alloc(8193,75),hash=digest(bytes);
 const descriptor=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 const f=globalThis.__audio={owner,requests:[],nativeCalls:0,local:new Map(),objects:new Map(),unexpectedCalls:0,original,parts};
 f.unexpected=()=>{f.unexpectedCalls++;throw Error('unexpected dispatch')};
 t.after(()=>{
  try{
   assert.equal(digest(readFileSync(original)),hash);
   assert.equal(f.unexpectedCalls,0);
   assert.equal(f.objects.get(other+'/'+job+'/part-0.m4a')?.toString(),'other');
   assert.equal(f.objects.get(owner+'/'+alternate+'/part-0.m4a')?.toString(),'different job');
  }finally{
   rmSync(root,{recursive:true,force:true});delete globalThis.__audio;
   if(descriptor)Object.defineProperty(globalThis,'localStorage',descriptor);else delete globalThis.localStorage;
  }
 });
 writeFileSync(original,bytes);mkdirSync(parts);writeFileSync(join(parts,'part-0.m4a'),bytes.subarray(0,1024));
 for(let i=0;i<count;i++)f.objects.set(folder+'/part-'+i+'.m4a',Buffer.alloc(512,i));
 f.objects.set(other+'/'+job+'/part-0.m4a',Buffer.from('other'));
 f.objects.set(owner+'/'+alternate+'/part-0.m4a',Buffer.from('different job'));
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:k=>f.local.get(k)??null,
  setItem:(k,v)=>{if(f.throwWrite)throw Error('locked');if(!f.dropWrite)f.local.set(k,v)},
  removeItem:k=>{if(f.throwWrite)throw Error('locked');if(!f.dropWrite)f.local.delete(k)},
 }});
 const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
 const client=createClient('https://offline.invalid','synthetic-only',{
  auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
  global:{fetch:async(raw,options)=>{
   const url=new URL(raw),path=url.pathname,method=options.method;
   if(url.origin!=='https://offline.invalid'||f.owner!==owner||f.authError)return f.unexpected();
   if(f.run&&method==='PATCH'&&path==='/rest/v1/sermon_transcripts'){
    if(url.searchParams.get('current_job_id')!=='eq.'+job||url.searchParams.get('user_id')!=='eq.'+owner)return f.unexpected();
    return json({current_job_id:job});
   }
   if(f.run&&method==='GET'&&path==='/rest/v1/sermon_transcript_parts'){
    if(url.searchParams.get('job_id')!=='eq.'+job||url.searchParams.get('user_id')!=='eq.'+owner||
       url.searchParams.get('recording_id')!=='eq.'+recording||url.searchParams.get('part_index')!=='eq.0')return f.unexpected();
    f.lookups++;return json([]);
   }
   if(method==='DELETE'&&['/rest/v1/sermon_transcripts','/rest/v1/sermon_transcript_parts'].includes(path)){
    const filters=Object.fromEntries(url.searchParams);
    const expected=path.endsWith('_parts')?{job_id:'eq.'+job,user_id:'eq.'+owner}
      :{recording_id:'eq.'+recording,current_job_id:'eq.'+job,user_id:'eq.'+owner};
    if(JSON.stringify(filters)!==JSON.stringify(expected))return f.unexpected();
    f.requests.push(path.split('/').pop());
    return f.rowError?json({message:'fixture'},503):json([]);
   }
   const body=JSON.parse(options.body);
   if(path==='/storage/v1/object/list/'+bucket&&method==='POST'){
    f.requests.push('list');
    if(body.prefix!==folder||body.offset!==0||body.limit!==100)return f.unexpected();
    if(f.listFails)return json({message:'offline'},503);
    const list=[...f.objects.keys()].filter(k=>k.startsWith(folder+'/')).sort().slice(0,100)
     .map(k=>({name:k.slice(folder.length+1)}));
    if(f.switchAtList)f.owner=other;
    return json(f.badList??list);
   }
   if(path==='/storage/v1/object/'+bucket&&method==='DELETE'){
    f.requests.push('remove');
    if(!body.prefixes?.length||body.prefixes.some(k=>!k.startsWith(folder+'/')||!f.objects.has(k)))return f.unexpected();
    if(f.removeFails)return json({message:'offline'},503);
    if(!f.silent)for(const k of body.prefixes)f.objects.delete(k);
    if(f.switchAtRemove)f.owner=other;
    return json([]);
   }
   return f.unexpected();
  }}
 });
 f.client={storage:client.storage,from:client.from.bind(client),functions:{invoke:f.unexpected},
  auth:{getSession:async()=>({data:{session:{user:{id:f.owner},access_token:'fixture'}},error:f.authError?Error('stale'):null})}};
 f.native={
  cancelTranscriptionUploads:async args=>{f.nativeCalls++;assert.deepEqual(args,{jobId:job});return {settled:!f.uploading}},
  cleanupTranscriptionParts:async args=>{
   f.nativeCalls++;assert.deepEqual(args,{token:job});if(f.localFails)throw Error('offline');
   rmSync(parts,{recursive:true,force:true});
  },
  uploadTranscriptionPart:f.unexpected,
 };
 f.m=await restart();
 return f;
}

test('process restart closes the exact abandoned job without replaying a paid request',async t=>{
 const f=await setup(t);
 const j=f.m.createTranscriptionJob(recording);j.jobId=job;
 f.m.beginDurableJob(j,owner);j.durability.mark(0);
 assert.equal(await f.m.recoverRecording(owner,recording),false);
 assert.equal(f.requests.length,0);
 const fresh=await restart();
 assert.equal(await fresh.recoverRecording(owner,recording),true);
 assert.deepEqual(f.requests,['sermon_transcripts','sermon_transcript_parts','list','remove','list']);
 assert.equal(f.objects.size,2);assert.equal(existsSync(f.parts),false);
 assert.equal(f.local.has(key),false);
 await fresh.recoverAbandonedJobs(owner);assert.equal(f.requests.length,5);
});

for(const mode of ['uploading','listFails','removeFails','silent','rowError','localFails','authError','switchAtList','switchAtRemove']){
 test('interrupted job keeps its journal until safe retry / '+mode,async t=>{
  const f=await setup(t);
  f.m.rememberRecovery(localStorage,owner,recording,job);
  f[mode]=true;
  assert.equal(await f.m.recoverRecording(owner,recording),false);
  assert.ok(f.local.has(key));
  if(mode==='uploading'||mode==='authError')assert.equal(f.requests.length,0);
  if(['switchAtList','rowError','listFails'].includes(mode))assert.ok(!f.requests.includes('remove'));
  f.owner=owner;f[mode]=false;
  assert.ok(await (await restart()).recoverRecording(owner,recording));
  assert.equal(f.objects.size,2);assert.equal(f.local.has(key),false);assert.ok(!existsSync(f.parts));
 });
}

test('terminal cleanup drains shifting pages without duplicate deletes or cross-owner changes',async t=>{
 const f=await setup(t,203);
 f.m.queueTerminalAudioCleanup(owner,job);
 await Promise.all([f.m.retryTerminalAudioCleanup(owner),f.m.retryTerminalAudioCleanup(owner)]);
 assert.deepEqual(f.requests,['list','remove','list','remove','list','remove','list']);
 assert.equal(f.objects.size,2);assert.ok(!f.local.has(queue));
});

for(const [name,badList] of Object.entries({
 duplicate:[{name:'part-1.m4a'},{name:'part-1.m4a'}],
 nested:[{name:'other/part-0.m4a'}],unknown:[{name:'original.m4a'}],missing:[{}],
})){
 test('unexpected temporary listing never authorizes removal / '+name,async t=>{
  const f=await setup(t);f.badList=badList;f.m.queueTerminalAudioCleanup(owner,job);
  await assert.rejects(f.m.retryTerminalAudioCleanup(owner));assert.ok(f.local.has(queue));
  assert.deepEqual(f.requests,['list']);
 });
}

for(const mode of ['capture','dispatch','terminal','terminal-remove','forget','failed-release']){
 test('device storage must acknowledge recovery state / '+mode,async t=>{
  const f=await setup(t);
  const m=f.m,j=m.createTranscriptionJob(recording);j.jobId=job;
  if(mode==='capture'){
   f.dropWrite=true;assert.throws(()=>m.beginDurableJob(j,owner));assert.equal(j.ownerId,null);
  }else if(mode==='terminal'){
   f.dropWrite=true;assert.throws(()=>m.queueTerminalAudioCleanup(owner,job));
  }else if(mode==='terminal-remove'){
   m.queueTerminalAudioCleanup(owner,job);f.dropWrite=true;
   await assert.rejects(m.retryTerminalAudioCleanup(owner));assert.ok(f.local.has(queue));
   f.dropWrite=false;await m.retryTerminalAudioCleanup(owner);assert.ok(!f.local.has(queue));
  }else{
   m.beginDurableJob(j,owner);
   if(mode==='dispatch'){
    f.dropWrite=true;assert.throws(()=>j.durability.mark(0));assert.equal(j.durability.pending(),null);
   }else{
    f.throwWrite=mode==='failed-release';f.dropWrite=!f.throwWrite;
    assert.throws(()=>m.releaseDurableJob(j,true));assert.ok(f.local.has(key));
    f.throwWrite=f.dropWrite=false;
    assert.equal(await m.recoverRecording(owner,recording),true);
   }
  }
 });
}

test('a stale authenticated response cannot remove terminal copies',async t=>{
 const f=await setup(t);
 f.m.queueTerminalAudioCleanup(owner,job);f.authError=true;
 await assert.rejects(f.m.retryTerminalAudioCleanup(owner));assert.deepEqual(f.requests,[]);
 assert.ok(f.local.has(queue));assert.equal(f.objects.size,5);
});

test('an empty final listing after an account change cannot prove cleanup',async t=>{
 const f=await setup(t,0);f.switchAtList=true;
 await assert.rejects(f.m.removeCloudAudio(owner,job));
 assert.deepEqual(f.requests,['list']);
});

test('parallel recovery cannot adopt another account’s successful cleanup for a colliding job',async t=>{
 const f=await setup(t);
 f.m.rememberRecovery(localStorage,owner,recording,job);
 f.m.rememberRecovery(localStorage,other,alternate,job);
 const results=await Promise.all([f.m.recoverRecording(owner,recording),f.m.recoverRecording(other,alternate)]);
 assert.deepEqual(results,[true,false]);assert.equal(f.m.listRecovery(localStorage,other).length,1);
});

for(const mode of ['lost response','lost dispatch marker','stale session']){
 test('transcription dispatch is bounded across retry / '+mode,async t=>{
  const f=await setup(t,1);f.run=true;f.lookups=0;
  const m=f.m,j=m.createTranscriptionJob(recording);j.jobId=job;j.registered=true;
  j.parts=[{partIndex:0,startMs:0,endMs:1000,sizeBytes:512}];
  m.beginDurableJob(j,owner);
  let uploads=0,calls=0,verified=false;
  f.native.uploadTranscriptionPart=async args=>{
   uploads++;assert.equal(args.token,job);assert.equal(args.partIndex,0);
   if(mode==='lost dispatch marker')f.dropWrite=true;
   return {success:true};
  };
  f.client.functions.invoke=async(name,{body})=>{
   calls++;
   verified=name==='transcribe-sermon-part'&&body.storagePath===folder+'/part-0.m4a'&&j.durability.pending()===0;
   return {error:Error('synthetic response loss')};
  };
  f.authError=mode==='stale session';
  const run=()=>m.runTranscriptionJob(j,'fixture.m4a',()=>{});
  await assert.rejects(run);
  if(mode==='lost response'){
   assert.ok(verified);assert.equal(j.durability.pending(),0);
   await assert.rejects(run);assert.equal(f.lookups,1);
   assert.equal(uploads,1);assert.equal(calls,1);
  }else{
   assert.equal(uploads,mode==='stale session'?0:1);assert.equal(calls,0);
  }
  f.dropWrite=f.authError=false;m.releaseDurableJob(j,false);
  assert.ok(await (await restart()).recoverRecording(owner,recording));
  assert.equal(calls,mode==='lost response'?1:0);
 });
}

for(const mode of ['signed out','other account','session error','late session change']){
 test('an abandoned job waits for its owner before touching local audio / '+mode,async t=>{
  const f=await setup(t);
  f.m.rememberRecovery(localStorage,owner,recording,job);
  const normal=f.client.auth.getSession;
  if(mode==='signed out')f.client.auth.getSession=async()=>({data:{session:null},error:null});
  if(mode==='other account')f.owner=other;
  if(mode==='session error')f.authError=true;
  if(mode==='late session change')f.switchAtList=true;
  assert.equal(await f.m.recoverRecording(owner,recording),false);
  assert.ok(f.local.has(key));assert.equal(f.objects.size,5);
  if(mode!=='late session change'){
   assert.equal(f.nativeCalls,0);assert.deepEqual(f.requests,[]);
   assert.ok(existsSync(f.parts));
  }
  f.owner=owner;f.authError=f.switchAtList=false;f.client.auth.getSession=normal;
  assert.equal(await f.m.recoverRecording(owner,recording),true);
  assert.ok(!existsSync(f.parts));assert.ok(!f.local.has(key));
 });
}
