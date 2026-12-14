import {createClient} from '@supabase/supabase-js';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {STAGING_PUBLISHABLE_KEY,ORIGIN} from '../../../scripts/run-staging-expired-token-ci.mjs';
import {spawnSync} from 'node:child_process';
import {ACTORS,BUCKET} from '../../subscriptions/transcription-cleanup/hosted/exercise.mjs';
import {createHash} from 'node:crypto';
import {existsSync,writeFileSync,rmSync,readdirSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
const JOB='12df896f-8a98-44dc-9d52-7c8ff0d17851';
const folder=a=>ACTORS[a]+'/'+JOB;
const bundle='com.rfgforge.solapath.staging';
const device=process.env.PROBE_DEVICE;
let stage='context';
function sim(...args){
 const r=spawnSync('/usr/bin/xcrun',['simctl',...args],{encoding:'utf8',timeout:45000,env:{PATH:'/usr/bin:/bin',HOME:process.env.HOME}});
 assert.equal(r.status,0);return r.stdout.trim();
}
const clients={};const receipt={kind:'ios_simulator_staging_storage',commit:process.env.GITHUB_SHA,physicalDevice:false,passed:false,cases:[],signedOut:0,nativeCancellationTested:false,productionAccessed:false};
try{
 assert.equal(process.env.GITHUB_REPOSITORY,'rodriguezdiego326-max/the-way-app');assert.equal(process.env.GITHUB_REF,'refs/heads/codex/a17-ios-live-storage');assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
 assert.ok(Date.now()<Date.parse('2026-12-14T01:55:00Z'));assert.equal(ORIGIN,'https://axlfbhiedcrefyffmfvs.supabase.co');
 assert.match(device,/^[A-Fa-f0-9-]{36}$/);
 assert.equal(process.env.GITHUB_EVENT_NAME,'push');
 stage='auth';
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
 // This staging fixture hides current_job_id. Both RLS policies require
 // the exact job UUID, recording ID and owner. This is a harness-only close.
 const close=async c=>{const v=await c.from('sermon_transcripts').delete().eq('recording_id','a17-ios-316-live').eq('user_id',ACTORS.A).select('recording_id');assert.equal(v.error,null);return v.data.length;};
 stage='initial_inventory';
 assert.deepEqual(await list(A,'A'),[]);assert.deepEqual(await list(B,'B'),[]);
 try {
  stage='peer_file';
  assert.equal((await upload(B,'B')).error,null);
  stage='peer_close';
  assert.equal(await close(clients.B),0);
  stage='simulator_input';
  const data=sim('get_app_container',device,bundle,'data');
  assert.ok(data.startsWith('/') && data.includes('/CoreSimulator/Devices/') && data.includes('/Containers/Data/Application/'));
  const file=data+'/Documents/live-input',probe=data+'/Documents/RecorderProbe/';
  assert.ok(!existsSync(probe+'probe.txt'));
  const token=(await clients.A.auth.getSession()).data.session.access_token;
  writeFileSync(file,JSON.stringify([token,STAGING_PUBLISHABLE_KEY]),{flag:'wx',mode:0o600});
  try {
    stage='simulator_launch';
    sim('launch',device,bundle);
    for(let i=0;i<110&&!existsSync(probe+'probe.txt');i++) await delay(1000);
    const state=readFileSync(probe+'probe.txt','utf8');
    if(/^failed_(prepare|upload|cancel|cleanup)$/.test(state))stage=state;
    assert.equal(state,'completed');
    assert.ok(!existsSync(file));
    assert.deepEqual(readdirSync(data+'/Library/Caches/RecorderProbeParts'),[]);
    receipt.nativeCancellationTested=true;
    receipt.cases.push('ios_file_upload','positive_progress_cancel_settled','local_parts_removed_original_intact');
  } finally {
    rmSync(file,{force:true});
    try{sim('terminate',device,bundle);}catch{}
  }
  stage='remote_match';
  assert.deepEqual(await list(A,'A'),['part-0.m4a']);
  stage='download';
  const result=await A.download(path('A'));
  assert.equal(result.error,null);
  const audio=Buffer.from(await result.data.arrayBuffer());
  assert.ok(audio.length>1024 && audio.length<=65536);
  stage='byte_comparison';
  assert.equal(createHash('sha256').update(audio).digest('hex'),readFileSync(probe+'part.sha256','utf8'));
  receipt.bytes=audio.length;receipt.cases.push('stored_bytes_match_native_part');
  assert.deepEqual(await list(B,'A'),[]);
  assert.deepEqual(await list(A,'B'),[]);
  assert.equal(await close(clients.B),0);
  receipt.cases.push('peer_isolation');
  stage='close_and_clean';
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
}catch{receipt.passed=false;receipt.error=stage;}
finally{for(const c of Object.values(clients)){try{const r=await c.auth.signOut({scope:'local'});if(r.error)throw Error();receipt.signedOut++;}catch{receipt.passed=false;receipt.error='signout_unconfirmed';}}}
writeFileSync('live-receipt.json',JSON.stringify(receipt,null,2));console.log(JSON.stringify(receipt));if(!receipt.passed)process.exitCode=1;
