import {createClient} from '@supabase/supabase-js';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {STAGING_PUBLISHABLE_KEY,ORIGIN} from '../../../../scripts/run-staging-expired-token-ci.mjs';
import {exercise,ACTORS} from './exercise.mjs';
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
 receipt.cases=await exercise(clients,removeTemporaryCloudAudio);receipt.passed=true;
}catch{receipt.passed=false;receipt.error='bounded_storage_check_failed';}
finally{for(const c of Object.values(clients)){try{const r=await c.auth.signOut({scope:'local'});if(r.error)throw Error();receipt.signedOut++;}catch{receipt.passed=false;receipt.error='signout_unconfirmed';}}}
console.log(JSON.stringify(receipt));if(!receipt.passed)process.exitCode=1;
