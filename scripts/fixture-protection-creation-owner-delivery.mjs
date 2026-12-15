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
 NAME='SOLAPATH Protection Fixture',GROUP_NAME='SOLAPATH Protection Fixture Owner Only',OWNER_EMAIL_SHA='b9e269565ecabc79d7f35fd894dd95c10a1d88985e32f9e02e96e7b67e53d968',BRANCH='codex/a17-fixture-protection-creation-sign',BUILD='5',PRIOR='bf532283-ba41-4be1-be3d-7b56dd0996c3',PRIOR2='8d7b4429-0f8d-48a9-b1bc-93698649a19d',PRIOR3='fe6d2e71-499f-4991-a491-ddd4b2def36e',PRIOR4='bd513a00-e20f-4795-9559-9e59a9d5374e',PRIOR_OWNER='7d828f6c4e4ca59d4f73986811cfbca900e1412f08cc3199cf1ce9faace015fa';
const ORIGIN='https://api.appstoreconnect.apple.com';
const digest=b=>createHash('sha256').update(b).digest('hex');
const check=(ok,reason)=>{if(!ok)throw Error(reason)};
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const output='out/fixture-protection-creation-signing-evidence';
const print=x=>console.log(JSON.stringify(x));
export function validateAudience(app,groups,testers,expectedOwnerHash=OWNER_EMAIL_SHA){
 check(app?.type==='apps'&&app.id===APP&&app.attributes?.bundleId===BUNDLE&&app.attributes?.name===NAME,'wrong_fixture_app');
 check(groups.length===1&&groups[0].id===GROUP&&groups[0].type==='betaGroups','wrong_fixture_groups');
 const a=groups[0].attributes;
 check(a?.name===GROUP_NAME&&a.isInternalGroup===true&&a.hasAccessToAllBuilds===false&&(a.publicLinkEnabled===false||a.publicLinkEnabled==null),'unexpected_group_access');
 check(testers.length===1&&testers[0].type==='betaTesters'&&uuid(testers[0].id)&&typeof testers[0].attributes?.email==='string'&&digest(testers[0].attributes.email.trim().toLowerCase())===expectedOwnerHash,'wrong_fixture_owner');
 return {appId:APP,bundleId:BUNDLE,groupId:GROUP,internalOnly:true,automaticDistribution:false,testerCount:1,testerIdSha256:digest(testers[0].id)};
}
export function validateBuildSet(builds,allowNew=false){
 check(Array.isArray(builds)&&builds.length>=4&&builds.length<=(allowNew?5:4)&&builds.every(b=>b.type==='builds'&&uuid(b.id))&&new Set(builds.map(b=>b.id)).size===builds.length,'unexpected_build_inventory');
 for(const [id,number] of [[PRIOR,'1'],[PRIOR2,'2'],[PRIOR3,'3'],[PRIOR4,'4']]){const prior=builds.find(b=>b.id===id);check(prior?.attributes?.version===number&&prior.attributes.processingState==='VALID'&&prior.attributes.expired===false&&prior.attributes.buildAudienceType==='INTERNAL_ONLY'&&prior.attributes.usesNonExemptEncryption===false,'prior_build_not_preserved')}
 const next=builds.find(b=>b.id!==PRIOR&&b.id!==PRIOR2&&b.id!==PRIOR3&&b.id!==PRIOR4);
 check(!next||(allowNew&&next.attributes?.version===BUILD),'unexpected_build_inventory');
 return next;
}
export function validateInventory(builds,assigned,nextId=null,assignedNext=false){
 const next=validateBuildSet(builds,!!nextId);
 check(nextId?(next?.id===nextId):!next,'unexpected_new_build');
 const wanted=[PRIOR,PRIOR2,PRIOR3,PRIOR4,...(assignedNext?[nextId]:[])].sort();
 check(Array.isArray(assigned)&&assigned.every(b=>b.type==='builds')&&JSON.stringify(assigned.map(b=>b.id).sort())===JSON.stringify(wanted),'unexpected_assignment_state');
}
export function validateRequest(method,path,body,id){
 const allowed=[`/v1/apps/${APP}`,`/v1/apps/${APP}/betaGroups?limit=200`,`/v1/betaGroups/${GROUP}/betaTesters?limit=200`,`/v1/betaGroups/${GROUP}/relationships/builds?limit=200`,`/v1/builds?filter[app]=${APP}&limit=200`];
 const dynamic=uuid(id)?['','/app','/preReleaseVersion','/individualTesters?limit=200','/buildBetaDetail'].map(x=>`/v1/builds/${id}${x}`):[];
 if(method==='GET'){check(body===undefined&&[...allowed,...dynamic].includes(path),'unapproved_read');return}
 check(method==='POST'&&uuid(id)&&id!==PRIOR&&id!==PRIOR2&&id!==PRIOR3&&id!==PRIOR4&&path===`/v1/betaGroups/${GROUP}/relationships/builds`,'unapproved_mutation');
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
 const audience=validateAudience(app,groups,testers);check(audience.testerIdSha256===PRIOR_OWNER,"owner_identity_changed");
 return {audience,builds,assigned};
}
export function validateProcessed(build,app,version,individual,beta,expected=BUILD){
 check(build?.type==='builds'&&uuid(build.id)&&build.attributes?.version===expected&&((expected==="1")?build.id===PRIOR:(expected==="2")?build.id===PRIOR2:(expected==="3")?build.id===PRIOR3:(expected==="4")?build.id===PRIOR4:expected===BUILD&&build.id!==PRIOR&&build.id!==PRIOR2&&build.id!==PRIOR3&&build.id!==PRIOR4)&&build.attributes.processingState==='VALID'&&build.attributes.expired===false&&build.attributes.buildAudienceType==='INTERNAL_ONLY'&&build.attributes.usesNonExemptEncryption===false,'unexpected_processed_fixture');
 check(app?.type==='apps'&&app.id===APP&&app.attributes?.bundleId===BUNDLE&&version?.type==='preReleaseVersions'&&version.attributes?.version==='1.0'&&version.attributes.platform==='IOS','wrong_fixture_build_app_or_version');
 check(Array.isArray(individual)&&individual.length===0&&beta?.type==='buildBetaDetails'&&beta.attributes.externalBuildState==='NOT_APPLICABLE','unexpected_individual_or_external_access');
}
async function details(c,id,expected=BUILD){
 const [build,app,version,individual,beta]=await Promise.all(['','/app','/preReleaseVersion','/individualTesters?limit=200','/buildBetaDetail'].map(x=>x.startsWith('/individual')?c.list(`/v1/builds/${id}${x}`,id):c.one(`/v1/builds/${id}${x}`,id)));
 validateProcessed(build,app,version,individual,beta,expected);return {build,beta};
}
async function verifyPrior(c){
 for(const [id,number] of [[PRIOR,'1'],[PRIOR2,'2'],[PRIOR3,'3'],[PRIOR4,'4']]){const {beta}=await details(c,id,number);check(beta.attributes.internalBuildState==='IN_BETA_TESTING','prior_build_not_testing')}
}
function save(name,value){writeFileSync(output+'/'+name+'.json',JSON.stringify(value,null,2)+'\n');print(value)}
function verifyContext(){
 const commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
 check(process.env.CM_BRANCH===BRANCH&&process.env.CM_COMMIT===commit&&process.env.FIXTURE_REVIEWED_COMMIT===commit&&process.env.CM_BUILD_DIR===resolve('.')&&!process.env.CM_TAG&&!process.env.CM_PULL_REQUEST_NUMBER&&/^[0-9a-f]{40}$/.test(commit),'wrong_fixture_context');return commit;
}
async function main(){
 const mode=process.argv[2],commit=verifyContext(),c=clientFor();check(['preflight','deliver'].includes(mode),'wrong_mode');
 const before=await inventory(c);validateInventory(before.builds,before.assigned);await verifyPrior(c);
 if(mode==='preflight'){
   save('preflight',{status:'FIXTURE_OWNER_PREFLIGHT_PASSED',sourceCommit:commit,audience:before.audience,priorBuildIds:[PRIOR,PRIOR2,PRIOR3,PRIOR4],priorBuildNumbers:[1,2,3,4],nextBuildNumber:5,existingAssignmentsPreserved:true,appleUploads:0,appleAssignments:0});return;
 }
 const p=JSON.parse(readFileSync(output+'/preflight.json','utf8')),signed=JSON.parse(readFileSync(output+'/signed.json','utf8')),ipa=process.argv[3];
 check(p.status==='FIXTURE_OWNER_PREFLIGHT_PASSED'&&p.sourceCommit===commit&&JSON.stringify(p.priorBuildIds)===JSON.stringify([PRIOR,PRIOR2,PRIOR3,PRIOR4])&&JSON.stringify(p.priorBuildNumbers)===JSON.stringify([1,2,3,4])&&p.nextBuildNumber===5&&p.existingAssignmentsPreserved===true,'missing_preflight');assert.deepEqual(before.audience,p.audience);
 check(signed.sourceCommit===commit&&signed.bundleId===BUNDLE&&signed.buildNumber===5&&signed.qualifiedCreationSource==="56f6cdc68259bebe2da30df43b783f9dda61f9de"&&signed.candidateOnly===true&&signed.shippingCacheByteIdenticalInCandidateBinary===false&&signed.candidateCacheSha256==="333a7bae45eaa88fbddfa68d0e9d6f0f6bc2fa889f748d0b666aa51d314f04fd"&&signed.candidateHarnessSha256==="7097a543fd86cf6c90fefbd3697de2e7673cffe3c9d1344ceea62d2dce0036fe"&&signed.priorShippingCacheSha256==='5b989bf03645efdaadfe45c056e1e9ace636da3e7c0683eb6615cfdd1fa86d8f'&&signed.lockEnforcementVerified===false&&signed.shareVerified===false&&signed.releaseReady===false&&signed.certSha256==="2e902ea4eb6e1ac1d492c48328d1d7613133ac9ac214e3e50f587a77fbaa9df1"&&signed.privacyManifestVerified===true&&signed.existingDistributionCertificateMatched===true&&signed.signedInternalOnly===true&&signed.unsignedApplicationPackageVerified===true&&signed.creationProtectedFileCandidate===true&&signed.directoryProtectionClaimed===false&&signed.physicalQualification===false&&signed.realProviderCalls===0&&digest(readFileSync(ipa))===signed.ipaSha256,'wrong_signed_fixture');
 save('progress',{status:'FIXTURE_UPLOAD_STARTED',sourceCommit:commit,ipaSha256:signed.ipaSha256,buildNumber:5});
 // Existing documented CLI; no repeated launch and no plaintext artifact publication.
 try{execFileSync('app-store-connect',['publish','--path',ipa,'--enable-package-validation','--altool-retries','1','--no-color'],{stdio:['ignore','pipe','pipe'],timeout:15*60*1000,maxBuffer:8*1024*1024})}catch{throw Error('upload_uncertain_read_only_inventory_required')}
 save('progress',{status:'FIXTURE_UPLOAD_ACCEPTED',sourceCommit:commit,ipaSha256:signed.ipaSha256,buildNumber:5});
 let found;
 for(let i=0;i<70;i++){
  const bs=await c.list(`/v1/builds?filter[app]=${APP}&limit=200`);
  found=validateBuildSet(bs,true);if(found){check(!['FAILED','INVALID'].includes(found.attributes.processingState),'apple_processing_failed');if(found.attributes.processingState==='VALID')break}
  await wait(15000);
 }
 check(found?.attributes?.processingState==='VALID','apple_processing_pending');
 await details(c,found.id);
 const fresh=await inventory(c);assert.deepEqual(fresh.audience,before.audience);validateInventory(fresh.builds,fresh.assigned,found.id);await verifyPrior(c);
 await c.api('POST',`/v1/betaGroups/${GROUP}/relationships/builds`,{data:[{type:'builds',id:found.id}]},found.id);
 let state;
 for(let i=0;i<30;i++){
   state=(await c.one(`/v1/builds/${found.id}/buildBetaDetail`,found.id)).attributes?.internalBuildState;
   if(state==='IN_BETA_TESTING')break;await wait(10000);
 }
 check(state==='IN_BETA_TESTING','owner_availability_pending');
 await details(c,found.id);
 const after=await inventory(c);assert.deepEqual(after.audience,before.audience);validateInventory(after.builds,after.assigned,found.id,true);await verifyPrior(c);
 save('delivery',{status:'FIXTURE_OWNER_ONLY_TESTFLIGHT_DELIVERED',sourceCommit:commit,buildNumber:5,version:'1.0',buildId:found.id,priorBuildIds:[PRIOR,PRIOR2,PRIOR3,PRIOR4],priorBuildsPreserved:true,candidateOnly:true,candidateCacheSha256:signed.candidateCacheSha256,ipaSha256:signed.ipaSha256,fixtureSha256:signed.fixtureSha256,audience:after.audience,processingState:'VALID',buildAudienceType:'INTERNAL_ONLY',internalBuildState:state,individualTesters:0,appleUploads:1,appleAssignments:1,realProviderCalls:0,creationProtectedFileCandidate:true,directoryProtectionClaimed:false,shippingCacheByteIdenticalInCandidateBinary:false,physicalQualification:false,releaseReady:false});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{const reason=/^[a-z_]+(?:_\d{3})?$/.test(e.message)?e.message:'fixture_verification_failed';try{save('failure',{status:'FIXTURE_SIGN_DELIVERY_STOPPED',reason,sourceCommit:process.env.CM_COMMIT})}catch{print({status:'FIXTURE_SIGN_DELIVERY_STOPPED',reason})}process.exitCode=1});
