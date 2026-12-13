import {createClient} from '@supabase/supabase-js';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {STAGING_PUBLISHABLE_KEY,ORIGIN} from '../../../../scripts/run-staging-expired-token-ci.mjs';
import {spawnSync} from 'node:child_process';
import {ACTORS,BUCKET,JOB,folder} from './exercise.mjs';
const clients={};const receipt={kind:'bounded_staging_storage_api',passed:false,cases:[],signedOut:0,nativeCancellationTested:false,productionAccessed:false};
try{
 assert.equal(process.env.GITHUB_REPOSITORY,'rodriguezdiego326-max/the-way-app');assert.equal(process.env.GITHUB_REF,'refs/heads/codex/a17-transcription-cleanup');assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
 assert.ok(Date.now()<Date.parse('2026-12-13T22:30:00Z'));assert.equal(ORIGIN,'https://axlfbhiedcrefyffmfvs.supabase.co');
 for(const a of ['A','B']){
  const name='SOLAPATH_STAGING_A17_PASSWORD_'+a,password=process.env[name];delete process.env[name];assert.ok(password?.length>=20);
  const c=createClient(ORIGIN,STAGING_PUBLISHABLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:(url,options)=>{assert.equal(new URL(url).origin,ORIGIN);return fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(20000)});}}});clients[a]=c;
  const r=await c.auth.signInWithPassword({email:`solapath-qualification-v2-a17-${a.toLowerCase()}@example.invalid`,password});assert.equal(r.error,null);assert.equal(r.data.user.id,ACTORS[a]);assert.equal((await c.auth.getUser()).data.user.id,ACTORS[a]);
 }
 const source=ts.transpileModule(readFileSync('src/lib/transcriptionTempCleanup.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
 const {removeTemporaryCloudAudio}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const A=clients.A.storage.from(BUCKET),B=clients.B.storage.from(BUCKET);
 const path=(a,i=0)=>folder(a)+'/part-'+i+'.m4a';
 const list=async(store,a)=>{const r=await store.list(folder(a));assert.equal(r.error,null);return r.data.map(x=>x.name).sort();};
 const upload=(store,a,i=0)=>store.upload(path(a,i),new Uint8Array(32),{contentType:'audio/mp4',upsert:true});
 const close=async c=>{const v=await c.from('sermon_transcripts').delete().eq('recording_id','a17-guard-27').eq('user_id',ACTORS.A).select('recording_id');assert.equal(v.error,null);return v.data.length;};
 assert.deepEqual(await list(A,'A'),[]);assert.deepEqual(await list(B,'B'),[]);
 try {
  assert.equal((await upload(B,'B')).error,null);assert.equal((await upload(A,'A')).error,null);
  assert.equal((await upload(A,'A',1)).error,null);
  assert.deepEqual(await list(A,'A'),['part-0.m4a','part-1.m4a']);
  receipt.cases.push('active_upserts');
  assert.equal(await close(clients.B),0);assert.deepEqual(await list(B,'A'),[]);
  receipt.cases.push('peer_cannot_close_or_list');
  const token=(await clients.A.auth.getSession()).data.session.access_token;
  const native=spawnSync('/tmp/a17-cancel',[],{input:token+'\n'+STAGING_PUBLISHABLE_KEY+'\n',encoding:'utf8',timeout:40000,env:{PATH:'/usr/bin:/bin'}});
  assert.equal(native.status,0);assert.equal(native.stdout.trim(),'settled');
  receipt.nativeCancellationTested=true;receipt.cases.push('swift_upload_progress_cancel_settled');
  assert.equal(await close(clients.A),1);receipt.cases.push('own_close');
  const denied=async i=>{const r=await upload(A,'A',i);assert.ok(r.error);assert.ok(/row.level security|unauthorized|forbidden/i.test(r.error.message)||String(r.error.statusCode)==='403');};
  await denied(0);receipt.cases.push('late_overwrite_denied');
  await removeTemporaryCloudAudio(A,ACTORS.A,JOB);assert.deepEqual(await list(A,'A'),[]);
  await denied(1);receipt.cases.push('late_insert_denied');
  await new Promise(resolve=>setTimeout(resolve,10000));
  assert.deepEqual(await list(A,'A'),[]);assert.deepEqual(await list(B,'B'),['part-0.m4a']);
  assert.equal((await upload(B,'B')).error,null);
  receipt.cases.push('delayed_empty_peer_active');
 } finally {
  const results=await Promise.allSettled(['A','B'].map(a=>removeTemporaryCloudAudio(clients[a].storage.from(BUCKET),ACTORS[a],JOB)));
  assert.ok(results.every(x=>x.status==='fulfilled'));
 }
 receipt.passed=true;
}catch{receipt.passed=false;receipt.error='bounded_storage_check_failed';}
finally{for(const c of Object.values(clients)){try{const r=await c.auth.signOut({scope:'local'});if(r.error)throw Error();receipt.signedOut++;}catch{receipt.passed=false;receipt.error='signout_unconfirmed';}}}
console.log(JSON.stringify(receipt));if(!receipt.passed)process.exitCode=1;
