// Complete distribution of the existing accepted IPA; this script cannot upload or build an app.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {makeToken} from './staging-apple-api-auth.mjs';
export const APP='6845691284',GROUP='2f3e2ef0-55a6-44d1-a590-dad6a6f1cec7';
export const BUILD_ID='628e39a2-d420-4eec-b1c5-061884050f00';
export const BUNDLE='com.rfgforge.solapath.staging';
const TESTER_HASH='5d9793f39ab3d4eb8a8950ec459027f291812ec421b651fb7db708c1a6feecad';
const SOURCE='52037ad4b5586e74b3685237d557dadb653f14df';
const IPA_HASH='9db8c994a9b2e109c856896251aca14fe2cbdf321069af7a215559398477bcef';
const digest=value=>createHash('sha256').update(value).digest('hex');
const check=(ok,code)=>{if(!ok)throw new Error(code);};
const OUT='out/staging-owner-completion';
let stage='context';

export function validateContext(env,commit,parent){
 check(env.CM_BRANCH==='codex/staging-export-native-v3'&&env.CM_COMMIT===commit&&
  env.SOLAPATH_OWNER_REVIEWED_COMMIT===commit&&/^[0-9a-f]{40}$/.test(commit)&&
  env.SOLAPATH_STAGING_APPLE_ID===APP&&!env.CM_TAG&&!env.CM_PULL_REQUEST_NUMBER&&
  parent==='026d616ec88f6fd6840d6103bedb648af78c8cf3','wrong_completion_context');
}
export function validateInventory({app,groups,testers,build,buildApp,version,individual}){
 check(app.type==='apps'&&app.id===APP&&app.attributes.bundleId===BUNDLE,'wrong_staging_app');
 check(groups.length===1&&groups[0].id===GROUP&&groups[0].type==='betaGroups','wrong_owner_group');
 const a=groups[0].attributes;
 check(a.name==='SOLAPATH Staging - Owner'&&a.isInternalGroup===true&&a.hasAccessToAllBuilds===false&&
  (a.publicLinkEnabled===false||a.publicLinkEnabled==null),'expanded_group_access');
 check(build.type==='builds'&&build.id===BUILD_ID&&build.attributes.version==='296'&&
  build.attributes.processingState==='VALID'&&build.attributes.expired===false&&
  build.attributes.buildAudienceType==='INTERNAL_ONLY'&&build.attributes.usesNonExemptEncryption===false,'wrong_processed_build');
 check(buildApp.type==='apps'&&buildApp.id===APP&&buildApp.attributes.bundleId===BUNDLE,'wrong_build_app');
 check(version.type==='preReleaseVersions'&&version.attributes.version==='0.3.1'&&version.attributes.platform==='IOS','wrong_build_version');
 check(individual.length===0,'unexpected_individual_testers');
 check(testers.length===1&&testers[0].type==='betaTesters'&&digest(testers[0].id)===TESTER_HASH,'owner_tester_changed');
}
export function validateMutation(method,path,body){
 check(method==='POST'&&path===`/v1/betaGroups/${GROUP}/relationships/builds`,'unapproved_mutation');
 assert.deepEqual(body,{data:[{type:'builds',id:BUILD_ID}]});
}
async function request(method,path,body){
 check(path.startsWith('/v1/')&&!path.includes('..'),'wrong_api_path');
 if(method!=='GET')validateMutation(method,path,body);
 const r=await fetch('https://api.appstoreconnect.apple.com'+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),
  headers:{Authorization:'Bearer '+makeToken(process.env),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
 if(!r.ok)throw new Error('apple_http_'+r.status);
 return r.status===204?null:await r.json();
}
async function one(path){return (await request('GET',path)).data;}
async function list(path){const r=await request('GET',path);check(Array.isArray(r.data)&&!r.links?.next,'unexpected_paginated_inventory');return r.data;}
async function inventory(){
 const [app,groups,testers,build,buildApp,version,individual]=await Promise.all([
  one(`/v1/apps/${APP}`),list(`/v1/apps/${APP}/betaGroups?limit=200`),
  list(`/v1/betaGroups/${GROUP}/relationships/betaTesters?limit=200`),one(`/v1/builds/${BUILD_ID}`),
  one(`/v1/builds/${BUILD_ID}/app`),one(`/v1/builds/${BUILD_ID}/preReleaseVersion`),
  list(`/v1/builds/${BUILD_ID}/individualTesters?limit=200`)]);
 validateInventory({app,groups,testers,build,buildApp,version,individual});
}
function save(name,value){mkdirSync(OUT,{recursive:true});writeFileSync(`${OUT}/${name}.json`,JSON.stringify(value,null,2)+'\n');}
async function main(){
 const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
 const commit=git('rev-parse','HEAD');validateContext(process.env,commit,git('rev-parse','HEAD^'));
 stage='existing_build_preflight';await inventory();
 const before=await list(`/v1/betaGroups/${GROUP}/relationships/builds?limit=200`);
 const alreadyAssigned=before.some(b=>b.type==='builds'&&b.id===BUILD_ID);
 save('preflight',{status:'ACCEPTED_BUILD_OWNER_PREFLIGHT_PASSED',completionCommit:commit,buildNumber:296,
  buildId:BUILD_ID,appId:APP,groupId:GROUP,testerCount:1,testerIdSha256:TESTER_HASH,alreadyAssigned});
 if(!alreadyAssigned){
  stage='assign_existing_owner';await request('POST',`/v1/betaGroups/${GROUP}/relationships/builds`,{data:[{type:'builds',id:BUILD_ID}]});
 }
 stage='verify_owner_delivery';let state;
 for(let attempt=0;attempt<30;attempt++){
  state=(await one(`/v1/builds/${BUILD_ID}/buildBetaDetail`)).attributes.internalBuildState;
  if(state==='IN_BETA_TESTING')break;
  console.log(JSON.stringify({status:'WAITING_FOR_OWNER_AVAILABILITY',buildNumber:296,internalBuildState:state}));
  await new Promise(done=>setTimeout(done,10000));
 }
 check(state==='IN_BETA_TESTING','owner_availability_pending');await inventory();
 const assigned=await list(`/v1/betaGroups/${GROUP}/relationships/builds?limit=200`);
 check(assigned.filter(b=>b.type==='builds'&&b.id===BUILD_ID).length===1,'owner_assignment_missing');
 const result={schemaVersion:1,status:'OWNER_ONLY_TESTFLIGHT_DELIVERED',buildNumber:296,version:'0.3.1',buildId:BUILD_ID,
  bundleId:BUNDLE,appId:APP,groupId:GROUP,groupName:'SOLAPATH Staging - Owner',testerCount:1,testerIdSha256:TESTER_HASH,
  sourceCommit:SOURCE,ipaSha256:IPA_HASH,completionCommit:commit,processingState:'VALID',buildAudienceType:'INTERNAL_ONLY',
  internalBuildState:state,individualTesters:0,automaticDistribution:false,completedAt:new Date().toISOString(),
  newUploadPerformed:false,deviceQualified:false,releaseReady:false};
 save('delivery',result);console.log(JSON.stringify(result));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){main().catch(error=>{
 const failure={status:'OWNER_COMPLETION_STOPPED',stage,buildNumber:296,reason:/^[a-z_0-9]{3,80}$/.test(error.message)?error.message:'verification_failed'};
 save('failure',failure);console.error(JSON.stringify(failure));process.exitCode=1;
});}
