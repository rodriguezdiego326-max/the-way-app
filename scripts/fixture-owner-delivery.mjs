// Fixed fixture only: fresh API audience verification, one upload, one group assignment.
// No production or staging app mutation, no credential or private IPA publication.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {makeToken} from './staging-apple-api-auth.mjs';
export const APP='6847428040',GROUP='93be9bb0-5d06-452d-9916-3f547abbec96',BUNDLE='org.solapath.fixture.audioprotection',
 NAME='SOLAPATH Protection Fixture',GROUP_NAME='SOLAPATH Protection Fixture Owner Only',OWNER_EMAIL_SHA='b9e269565ecabc79d7f35fd894dd95c10a1d88985e32f9e02e96e7b67e53d968',BRANCH='codex/a17-hardware-fixture-sign',BUILD='1';
const ORIGIN='https://api.appstoreconnect.apple.com';
const digest=b=>createHash('sha256').update(b).digest('hex');
const check=(ok,reason)=>{if(!ok)throw Error(reason)};
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const output='out/fixture-signing-evidence';
const print=x=>console.log(JSON.stringify(x));
export function validateAudience(app,groups,testers,expectedOwnerHash=OWNER_EMAIL_SHA){
 check(app?.type==='apps'&&app.id===APP&&app.attributes?.bundleId===BUNDLE&&app.attributes?.name===NAME,'wrong_fixture_app');
 check(groups.length===1&&groups[0].id===GROUP&&groups[0].type==='betaGroups','wrong_fixture_groups');
 const a=groups[0].attributes;
 check(a?.name===GROUP_NAME&&a.isInternalGroup===true&&a.hasAccessToAllBuilds===false&&(a.publicLinkEnabled===false||a.publicLinkEnabled==null),'unexpected_group_access');
 check(testers.length===1&&testers[0].type==='betaTesters'&&uuid(testers[0].id)&&typeof testers[0].attributes?.email==='string'&&digest(testers[0].attributes.email.trim().toLowerCase())===expectedOwnerHash,'wrong_fixture_owner');
 return {appId:APP,bundleId:BUNDLE,groupId:GROUP,internalOnly:true,automaticDistribution:false,testerCount:1,testerIdSha256:digest(testers[0].id)};
}
export function validateInventory(builds,assigned){
 check(Array.isArray(builds)&&builds.length===0&&Array.isArray(assigned)&&assigned.length===0,'fixture_build_already_exists_or_not_empty');
}
export function validateRequest(method,path,body,id){
 const allowed=[`/v1/apps/${APP}`,`/v1/apps/${APP}/betaGroups?limit=200`,`/v1/betaGroups/${GROUP}/betaTesters?limit=200`,`/v1/betaGroups/${GROUP}/relationships/builds?limit=200`,`/v1/builds?filter[app]=${APP}&limit=200`];
 const dynamic=uuid(id)?['','/app','/preReleaseVersion','/individualTesters?limit=200','/buildBetaDetail'].map(x=>`/v1/builds/${id}${x}`):[];
 if(method==='GET'){check(body===undefined&&[...allowed,...dynamic].includes(path),'unapproved_read');return}
 check(method==='POST'&&uuid(id)&&path===`/v1/betaGroups/${GROUP}/relationships/builds`,'unapproved_mutation');
 assert.deepEqual(body,{data:[{type:'builds',id}]});
}
export function clientFor(fetcher=fetch,token=()=>makeToken(process.env),pause=wait){
 async function api(method,path,body,id){
  validateRequest(method,path,body,id);
  for(let i=0;i<3;i++){
   let response;try{response=await fetcher(ORIGIN+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token(),'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)})}
   catch{if(method==='GET'&&i<2){await pause(1000*(i+1));continue}throw Error(method==='POST'?'assignment_uncertain':'apple_transport_failed')}
   if(!response.ok){if(method==='GET'&&i<2&&(response.status===429||response.status>=500)){await pause(1000*(i+1));continue}throw Error('apple_http_'+response.status)}
   if(response.status===204)return null;
   let data;try{data=await response.text()}catch{throw Error('apple_response_unavailable')}
   check(Buffer.byteLength(data)<2*1024*1024,'apple_response_limit');
   try{return JSON.parse(data)}catch{throw Error('apple_response_invalid')}
  }
 }
 return {api,one:async(path,id)=>(await api('GET',path,undefined,id)).data,list:async(path,id)=>{const r=await api('GET',path,undefined,id);check(Array.isArray(r.data)&&!r.links?.next,'paginated_or_invalid_inventory');return r.data}};
}
async function inventory(c){
 const [app,groups,testers,builds,assigned]=await Promise.all([c.one(`/v1/apps/${APP}`),c.list(`/v1/apps/${APP}/betaGroups?limit=200`),c.list(`/v1/betaGroups/${GROUP}/betaTesters?limit=200`),c.list(`/v1/builds?filter[app]=${APP}&limit=200`),c.list(`/v1/betaGroups/${GROUP}/relationships/builds?limit=200`)]);
 return {audience:validateAudience(app,groups,testers),builds,assigned};
}
export function validateProcessed(build,app,version,individual,beta){
 check(build?.type==='builds'&&uuid(build.id)&&build.attributes?.version===BUILD&&build.attributes.processingState==='VALID'&&build.attributes.expired===false&&build.attributes.buildAudienceType==='INTERNAL_ONLY'&&build.attributes.usesNonExemptEncryption===false,'unexpected_processed_fixture');
 check(app?.type==='apps'&&app.id===APP&&app.attributes?.bundleId===BUNDLE&&version?.type==='preReleaseVersions'&&version.attributes?.version==='1.0'&&version.attributes.platform==='IOS','wrong_fixture_build_app_or_version');
 check(Array.isArray(individual)&&individual.length===0&&beta?.type==='buildBetaDetails'&&beta.attributes.externalBuildState==='NOT_APPLICABLE','unexpected_individual_or_external_access');
}
async function details(c,id){
 const [build,app,version,individual,beta]=await Promise.all(['','/app','/preReleaseVersion','/individualTesters?limit=200','/buildBetaDetail'].map(x=>x.startsWith('/individual')?c.list(`/v1/builds/${id}${x}`,id):c.one(`/v1/builds/${id}${x}`,id)));
 validateProcessed(build,app,version,individual,beta);return {build,beta};
}
function save(name,value){writeFileSync(output+'/'+name+'.json',JSON.stringify(value,null,2)+'\n');print(value)}
function verifyContext(){
 const commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
 check(process.env.CM_BRANCH===BRANCH&&process.env.CM_COMMIT===commit&&process.env.FIXTURE_REVIEWED_COMMIT===commit&&process.env.CM_BUILD_DIR===resolve('.')&&!process.env.CM_TAG&&!process.env.CM_PULL_REQUEST_NUMBER&&/^[0-9a-f]{40}$/.test(commit),'wrong_fixture_context');return commit;
}
async function main(){
 const mode=process.argv[2],commit=verifyContext(),c=clientFor();check(['preflight','deliver'].includes(mode),'wrong_mode');
 const before=await inventory(c);validateInventory(before.builds,before.assigned);
 if(mode==='preflight'){
   save('preflight',{status:'FIXTURE_OWNER_PREFLIGHT_PASSED',sourceCommit:commit,audience:before.audience,emptyBuildInventory:true,appleUploads:0,appleAssignments:0});return;
 }
 const p=JSON.parse(readFileSync(output+'/preflight.json','utf8')),signed=JSON.parse(readFileSync(output+'/signed.json','utf8')),ipa=process.argv[3];
 check(p.status==='FIXTURE_OWNER_PREFLIGHT_PASSED'&&p.sourceCommit===commit&&p.emptyBuildInventory===true,'missing_preflight');assert.deepEqual(before.audience,p.audience);
 check(signed.sourceCommit===commit&&signed.bundleId===BUNDLE&&signed.buildNumber===1&&signed.signedInternalOnly===true&&signed.unsignedApplicationPackageVerified===true&&signed.physicalQualification===false&&signed.realProviderCalls===0&&digest(readFileSync(ipa))===signed.ipaSha256,'wrong_signed_fixture');
 save('progress',{status:'FIXTURE_UPLOAD_STARTED',sourceCommit:commit,ipaSha256:signed.ipaSha256,buildNumber:1});
 // Existing documented CLI; no repeated launch and no plaintext artifact publication.
 try{execFileSync('app-store-connect',['publish','--path',ipa,'--enable-package-validation','--altool-retries','1','--no-color'],{stdio:['ignore','pipe','pipe'],timeout:15*60*1000,maxBuffer:8*1024*1024})}catch{throw Error('upload_uncertain_read_only_inventory_required')}
 save('progress',{status:'FIXTURE_UPLOAD_ACCEPTED',sourceCommit:commit,ipaSha256:signed.ipaSha256,buildNumber:1});
 let found;
 for(let i=0;i<70;i++){
  const bs=await c.list(`/v1/builds?filter[app]=${APP}&limit=200`);
  check(bs.length<=1&&bs.every(b=>b.type==='builds'&&uuid(b.id)&&b.attributes?.version===BUILD),'unexpected_build_inventory');
  found=bs[0];if(found){check(!['FAILED','INVALID'].includes(found.attributes.processingState),'apple_processing_failed');if(found.attributes.processingState==='VALID')break}
  await wait(15000);
 }
 check(found?.attributes?.processingState==='VALID','apple_processing_pending');
 await details(c,found.id);
 const fresh=await inventory(c);assert.deepEqual(fresh.audience,before.audience);check(fresh.assigned.length===0&&fresh.builds.length===1&&fresh.builds[0].id===found.id,'unexpected_assignment_state');
 await c.api('POST',`/v1/betaGroups/${GROUP}/relationships/builds`,{data:[{type:'builds',id:found.id}]},found.id);
 let state;
 for(let i=0;i<30;i++){
   state=(await c.one(`/v1/builds/${found.id}/buildBetaDetail`,found.id)).attributes?.internalBuildState;
   if(state==='IN_BETA_TESTING')break;await wait(10000);
 }
 check(state==='IN_BETA_TESTING','owner_availability_pending');
 await details(c,found.id);
 const after=await inventory(c);assert.deepEqual(after.audience,before.audience);check(after.assigned.length===1&&after.assigned[0].id===found.id&&after.builds.length===1&&after.builds[0].id===found.id,'owner_assignment_unverified');
 save('delivery',{status:'FIXTURE_OWNER_ONLY_TESTFLIGHT_DELIVERED',sourceCommit:commit,buildNumber:1,version:'1.0',buildId:found.id,ipaSha256:signed.ipaSha256,fixtureSha256:signed.fixtureSha256,audience:after.audience,processingState:'VALID',buildAudienceType:'INTERNAL_ONLY',internalBuildState:state,individualTesters:0,appleUploads:1,appleAssignments:1,realProviderCalls:0,physicalQualification:false,releaseReady:false});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{const reason=/^[a-z_]+(?:_\d{3})?$/.test(e.message)?e.message:'fixture_verification_failed';try{save('failure',{status:'FIXTURE_SIGN_DELIVERY_STOPPED',reason,sourceCommit:process.env.CM_COMMIT})}catch{print({status:'FIXTURE_SIGN_DELIVERY_STOPPED',reason})}process.exitCode=1});
