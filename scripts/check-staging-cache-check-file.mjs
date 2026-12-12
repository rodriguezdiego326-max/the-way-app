// Validates a returned native observation; it is not cryptographic device attestation.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
let model;
export async function cacheModel(){
 if(!model)model=build({entryPoints:['src/stagingExport/cacheCheck.ts'],bundle:true,write:false,format:'esm',platform:'node',tsconfig:'tsconfig.app.json'})
  .then(r=>import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].text).toString('base64')));
 return model;
}
export async function verifyCacheObservation(raw,{sourceCommit,build:buildNumber,now=Date.now()}={}){
 try{
  assert.equal(typeof raw,'string');assert.ok(Buffer.byteLength(raw)<16000);assert.ok(Number.isFinite(now));
  assert.match(sourceCommit,/^[a-f0-9]{40}$/);assert.match(buildNumber,/^[1-9][0-9]*$/);
  const r=JSON.parse(raw);assert.equal(raw,JSON.stringify(r,null,2));
  assert.deepEqual(Object.keys(r).sort(),['schemaVersion','kind','sourceCommit','app','runId','startedAt','savedAt','nativePlatform','observations','syntheticFilesOnly','accountDataIncluded','diagnosticInvokedCleanup','cryptographicDeviceAttestation','fullA17Pass','releaseReady'].sort());
  assert.equal(r.schemaVersion,1);assert.equal(r.kind,'solapath_native_cache_observation');assert.equal(r.nativePlatform,'ios');
  assert.equal(r.syntheticFilesOnly,true);
  for(const field of ['accountDataIncluded','diagnosticInvokedCleanup','cryptographicDeviceAttestation','fullA17Pass','releaseReady'])assert.equal(r[field],false);
  const {parseJournal,CACHE_CHECK_BUNDLE}=await cacheModel();
  const j=parseJournal(JSON.stringify({schemaVersion:1,sourceCommit:r.sourceCommit,app:r.app,runId:r.runId,startedAt:r.startedAt,pending:null,observations:r.observations}),sourceCommit,
   {id:CACHE_CHECK_BUNDLE,version:'0.3.1',build:buildNumber},new Date(now).toISOString());
  assert.equal(j.observations.length,2);assert.equal(typeof r.savedAt,'string');assert.equal(new Date(r.savedAt).toISOString(),r.savedAt);
  assert.ok(Date.parse(r.savedAt)>=Date.parse(j.observations[1].observedAt)&&Date.parse(r.savedAt)<=now+60000);
  return {schemaVersion:1,status:'NATIVE_CACHE_OBSERVATION_CONSISTENT',sourceCommit,buildNumber,
   sha256:createHash('sha256').update(raw).digest('hex'),cases:2,expectedFilesBeforeEach:2,exportFilesAfterEach:0,
   cacheControlsPreserved:true,documentControlsPreserved:true,deviceIdentity:'REQUIRES_OWNER_AND_SIGNED_BUILD_CORRELATION',
   cryptographicDeviceAttestation:false,fullA17Pass:false,releaseReady:false};
 }catch{throw Error('staging_cache_observation_invalid');}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{assert.equal(process.argv.length,5);console.log(JSON.stringify(await verifyCacheObservation(readFileSync(process.argv[2],'utf8'),{sourceCommit:process.argv[3],build:process.argv[4]})));}
 catch{console.error('staging_cache_observation_invalid');process.exitCode=1;}
}
