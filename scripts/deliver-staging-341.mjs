import {receive,prepareRunnerChallenge} from './owner-envelope.mjs';
// Manual delivery of the existing signed IPA. No app compilation or signing.
import assert from 'node:assert/strict';
import {createHash,createDecipheriv} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {makeToken} from './staging-apple-api-auth.mjs';

export const APP='6845691284',GROUP='2f3e2ef0-55a6-44d1-a590-dad6a6f1cec7';
export const BUNDLE='com.rfgforge.solapath.staging',BUILD=341,VERSION='0.3.1';
export const BRANCH='codex/staging-341-transfer',BASE='dcce1576e98d285108e8fa50bd764635408c8636';
export const SOURCE='dcce1576e98d285108e8fa50bd764635408c8636';
export const IPA_HASH='9177f7b61ed6e5568408a91939d4d99866ab35cb28a8e4660b4e4bdde7c7841e',IPA_BYTES=11207278;
export const TESTER_HASH='5d9793f39ab3d4eb8a8950ec459027f291812ec421b651fb7db708c1a6feecad';
export const ENCRYPTED_IPA_PARTS=Array.from({length:43},(_,i)=>
 'tests/subscriptions/encrypted-artifacts/Build341.ipa.enc.part'+String(i).padStart(3,'0'));
const CIPHER_HASH='53928b1b84b5c9dc48bb5a628b08e4dd4ad6e7c818823cc870ca1287c7971fcd';
const KEY_HASH='cce84a0950bff2b5eefe100ed426eb3d9021f0779e0be3d0e95a4e1b49c58de4';
const AAD=Buffer.from(`SOLAPATH Staging Build ${BUILD}; source ${SOURCE}`);
const OUT='out/staging-341-delivery',IPA=OUT+'/Build341.ipa';
const RECEIPT='tests/subscriptions/evidence/SERMON-SCREEN-SIGNED-BUILD341-RECEIPT-2026-12-14.json';
const RECEIPT_HASH='97d21cfd44c81198080ce6727b90668eae20d2b0247c630d686046af2fe7ffee';
const ORIGIN='https://api.appstoreconnect.apple.com';
export const digest=value=>createHash('sha256').update(value).digest('hex');
const check=(ok,code)=>{if(!ok)throw Error(code);};
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let stage='context';

export function readEncryptedArtifact(){
 const parts=ENCRYPTED_IPA_PARTS.map(path=>readFileSync(path));
 const envelope=Buffer.concat(parts);
 check(parts.slice(0,-1).every(part=>part.length===262144)&&parts.at(-1).length>0&&parts.at(-1).length<=262144,
  'wrong_encrypted_artifact');
 return envelope;
}

export function validateContext(env,commit,parent,root){
 check(env.CM_BRANCH===BRANCH&&env.CM_COMMIT===commit&&env.SOLAPATH_DELIVERY_REVIEWED_COMMIT===commit&&
  /^[0-9a-f]{40}$/.test(commit)&&parent===BASE&&env.CM_BUILD_DIR===root&&env.SOLAPATH_STAGING_APPLE_ID===APP&&
  !env.CM_TAG&&!env.CM_PULL_REQUEST_NUMBER,'wrong_delivery_context');
}
export function decryptEnvelope(encodedKey,envelope,aad=AAD){
 check(typeof encodedKey==='string'&&/^[A-Za-z0-9+/]{43}=$/.test(encodedKey),'wrong_transfer_key');
 const key=Buffer.from(encodedKey,'base64');check(key.length===32&&key.toString('base64')===encodedKey,'wrong_transfer_key');
 check(Buffer.isBuffer(envelope)&&envelope.length>=28,'wrong_encrypted_artifact');
 const decipher=createDecipheriv('aes-256-gcm',key,envelope.subarray(0,12));
 decipher.setAAD(aad);decipher.setAuthTag(envelope.subarray(12,28));
 return Buffer.concat([decipher.update(envelope.subarray(28)),decipher.final()]);
}
export function recoverArtifact(encodedKey,envelope){
 check(envelope.length===IPA_BYTES+28&&digest(envelope)===CIPHER_HASH,'wrong_encrypted_artifact');
 check(typeof encodedKey==='string'&&digest(Buffer.from(encodedKey,'base64'))===KEY_HASH,'wrong_transfer_key');
 const bytes=decryptEnvelope(encodedKey,envelope);
 check(bytes.length===IPA_BYTES&&digest(bytes)===IPA_HASH,'artifact_hash_mismatch');return bytes;
}
export function validateArtifact(receiptBytes,ipaBytes){
 check(digest(receiptBytes)===RECEIPT_HASH&&ipaBytes.length===IPA_BYTES&&digest(ipaBytes)===IPA_HASH,'artifact_hash_mismatch');
 const r=JSON.parse(receiptBytes);check(r.signedInternalOnly===true&&r.directCloudCheck===false&&r.generatedAudioOnly===true&&r.simulatedTransport===true&&r.sourceCommit===SOURCE&&
  r.bundleId===BUNDLE&&r.buildNumber===BUILD&&r.ipaSha256===IPA_HASH&&
  r.nativeSplitting===true&&r.screenCheck?.cases===15&&r.screenCheck.actualIndexedDB===true&&r.simulatorCheck?.status==='PASS'&&r.simulatorCheck.completedCaseCount===15&&r.simulatorCheck.realProviderCalls===0&&r.deviceQualified===false&&r.releaseReady===false,'wrong_signed_receipt');
 return r;
}
export function normalizeTester(t){
 check(t?.type==='betaTesters'&&uuid(t.id),'invalid_tester_relation');return{type:t.type,idSha256:digest(t.id)};
}
export function validateAudience({app,groups,testers}){
 check(app?.type==='apps'&&app.id===APP&&app.attributes?.bundleId===BUNDLE&&app.attributes.name==='SOLAPATH Staging','wrong_staging_app');
 check(Array.isArray(groups)&&groups.length===1&&groups[0].type==='betaGroups'&&groups[0].id===GROUP,'wrong_owner_group');
 const a=groups[0].attributes;
 check(a?.name==='SOLAPATH Staging - Owner'&&a.isInternalGroup===true&&a.hasAccessToAllBuilds===false&&
  (a.publicLinkEnabled===false||a.publicLinkEnabled==null),'expanded_group_access');
 check(Array.isArray(testers)&&testers.length===1&&testers[0].type==='betaTesters'&&testers[0].idSha256===TESTER_HASH,'owner_tester_changed');
 return{appId:APP,bundleId:BUNDLE,groupId:GROUP,groupName:a.name,testerCount:1,testerIdSha256:TESTER_HASH,
  internalOnly:true,automaticDistribution:false};
}
export function selectBuild(builds){
 check(Array.isArray(builds)&&builds.every(b=>b.type==='builds'&&uuid(b.id)&&/^[1-9][0-9]*$/.test(b.attributes?.version)),'invalid_build_inventory');
 const matches=builds.filter(b=>b.attributes.version===String(BUILD));check(matches.length<=1,'ambiguous_build_inventory');
 return matches[0]??null;
}
export function requireNewBuild(builds){
 check(selectBuild(builds)===null,'build_already_exists');
 check(builds.every(b=>Number(b.attributes.version)<BUILD),'build_number_not_fresh');
}
export function validateBuild({build,app,version,individual,beta}){
 check(build?.type==='builds'&&uuid(build.id)&&build.attributes?.version===String(BUILD)&&
  build.attributes.processingState==='VALID'&&build.attributes.expired===false&&
  build.attributes.buildAudienceType==='INTERNAL_ONLY'&&build.attributes.usesNonExemptEncryption===false,'wrong_processed_build');
 check(app?.type==='apps'&&app.id===APP&&app.attributes?.bundleId===BUNDLE,'wrong_build_app');
 check(version?.type==='preReleaseVersions'&&version.attributes?.version===VERSION&&version.attributes.platform==='IOS','wrong_build_version');
 check(Array.isArray(individual)&&individual.length===0,'unexpected_individual_testers');
 check(beta?.type==='buildBetaDetails'&&beta.attributes?.externalBuildState==='NOT_APPLICABLE','unexpected_external_access');
}
export function validateRequest(method,path,body,buildId){
 const fixed=[`/v1/apps/${APP}`,`/v1/apps/${APP}/betaGroups?limit=200`,
  `/v1/betaGroups/${GROUP}/relationships/betaTesters?limit=200`,
  `/v1/betaGroups/${GROUP}/relationships/builds?limit=200`,`/v1/builds?filter[app]=${APP}&limit=200`];
 if(method==='GET'){
  check(body===undefined,'unexpected_get_body');
  const dynamic=uuid(buildId)?['','/app','/preReleaseVersion','/individualTesters?limit=200','/buildBetaDetail'].map(s=>`/v1/builds/${buildId}${s}`):[];
  check([...fixed,...dynamic].includes(path),'unapproved_read');return;
 }
 check(method==='POST'&&uuid(buildId)&&path===`/v1/betaGroups/${GROUP}/relationships/builds`,'unapproved_mutation');
 assert.deepEqual(body,{data:[{type:'builds',id:buildId}]});
}
export function createClient(send){
 const request=async(method,path,body,buildId)=>{validateRequest(method,path,body,buildId);return send(method,path,body);};
 const one=async(path,id)=>(await request('GET',path,undefined,id)).data;
 const list=async(path,id)=>{const r=await request('GET',path,undefined,id);check(Array.isArray(r.data)&&!r.links?.next,'unexpected_paginated_inventory');return r.data;};
 return{request,one,list};
}
export function createTransport({fetcher=fetch,token=()=>makeToken(process.env),wait=pause}={}){
 const once=async(method,path,body)=>{
  // Resolve credentials outside the network error boundary; configuration errors are not retried.
  const headers={Authorization:'Bearer '+token(),'Content-Type':'application/json'};
  let response;
  try{response=await fetcher(ORIGIN+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers,
   body:body===undefined?undefined:JSON.stringify(body)});}catch{throw Error('apple_transport_failed');}
  check(response.ok,'apple_http_'+response.status);if(response.status===204)return null;
  let text;try{text=await response.text();}catch{throw Error('apple_transport_failed');}
  check(Buffer.byteLength(text)<2*1024*1024,'apple_response_limit');
  try{return JSON.parse(text);}catch{throw Error('apple_response_invalid');}
 };
 return async(method,path,body)=>{
  for(let attempt=0;attempt<3;attempt++){
   try{return await once(method,path,body);}catch(error){
    const transient=error.message==='apple_transport_failed'||/^apple_http_(429|5\d\d)$/.test(error.message);
    if(method!=='GET'||!transient||attempt===2)throw error;
    console.log(JSON.stringify({status:'RETRYING_APPLE_READ',attempt:attempt+1}));await wait(1000*(attempt+1));
   }
  }
 };
}
async function audience(client){
 const [app,groups,testers]=await Promise.all([client.one(`/v1/apps/${APP}`),client.list(`/v1/apps/${APP}/betaGroups?limit=200`),
  client.list(`/v1/betaGroups/${GROUP}/relationships/betaTesters?limit=200`)]);
 return validateAudience({app,groups,testers:testers.map(normalizeTester)});
}
async function inventory(client,readAudience=audience){
 const [currentAudience,builds,assigned]=await Promise.all([readAudience(client),client.list(`/v1/builds?filter[app]=${APP}&limit=200`),
  client.list(`/v1/betaGroups/${GROUP}/relationships/builds?limit=200`)]);
 check(assigned.every(x=>x.type==='builds'&&uuid(x.id))&&new Set(assigned.map(x=>x.id)).size===assigned.length,'invalid_group_builds');
 return{audience:currentAudience,builds,assigned,build:selectBuild(builds)};
}
async function details(client,id){
 const [build,app,version,individual,beta]=await Promise.all(['','/app','/preReleaseVersion','/individualTesters?limit=200','/buildBetaDetail']
  .map(s=>s.startsWith('/individual')?client.list(`/v1/builds/${id}${s}`,id):client.one(`/v1/builds/${id}${s}`,id)));
 const result={build,app,version,individual,beta};validateBuild(result);return result;
}
function save(name,value){mkdirSync(OUT,{recursive:true});writeFileSync(`${OUT}/${name}.json`,JSON.stringify(value,null,2)+'\n');}
export async function executeDelivery(client,{artifact,verifyPackage,upload,wait=pause,saveReceipt=save,readAudience=audience}){
 stage='owner_preflight';const before=await inventory(client,readAudience);requireNewBuild(before.builds);
 saveReceipt('preflight',{status:'OWNER_ONLY_PREFLIGHT_PASSED',buildNumber:BUILD,sourceCommit:SOURCE,audience:before.audience,
  targetBuildAbsent:true,checkedAt:new Date().toISOString()});
 stage='artifact';await artifact();await verifyPackage();
 stage='final_preflight';const current=await inventory(client,readAudience);requireNewBuild(current.builds);
 assert.deepEqual(current.audience,before.audience);assert.deepEqual(current.assigned.map(x=>x.id).sort(),before.assigned.map(x=>x.id).sort());
 stage='upload';saveReceipt('progress',{status:'UPLOAD_STARTED',buildNumber:BUILD,sourceCommit:SOURCE,ipaSha256:IPA_HASH});
 await upload();saveReceipt('progress',{status:'UPLOAD_ACCEPTED_PROCESSING',buildNumber:BUILD,sourceCommit:SOURCE,ipaSha256:IPA_HASH});
 stage='processing';let found;
 for(let i=0;i<80;i++){
  found=selectBuild(await client.list(`/v1/builds?filter[app]=${APP}&limit=200`));
  if(found){check(!['FAILED','INVALID'].includes(found.attributes.processingState),'apple_processing_failed');if(found.attributes.processingState==='VALID')break;}
  console.log(JSON.stringify({status:'WAITING_FOR_APPLE_PROCESSING',buildNumber:BUILD,attempt:i+1}));await wait(15000);
 }
 check(found?.attributes.processingState==='VALID','apple_processing_pending');
 stage='owner_assignment';await details(client,found.id);assert.deepEqual(await readAudience(client),before.audience);
 const prior=await client.list(`/v1/betaGroups/${GROUP}/relationships/builds?limit=200`);assert.deepEqual(prior.map(x=>x.id).sort(),before.assigned.map(x=>x.id).sort());
 await client.request('POST',`/v1/betaGroups/${GROUP}/relationships/builds`,{data:[{type:'builds',id:found.id}]},found.id);
 stage='verify_delivery';let state;
 for(let i=0;i<30;i++){
  state=(await client.one(`/v1/builds/${found.id}/buildBetaDetail`,found.id)).attributes.internalBuildState;
  if(state==='IN_BETA_TESTING')break;await wait(10000);
 }
 check(state==='IN_BETA_TESTING','owner_availability_pending');await details(client,found.id);
 const after=await inventory(client,readAudience);assert.deepEqual(after.audience,before.audience);
 const expected=[...before.assigned.map(x=>x.id),found.id].sort();assert.deepEqual(after.assigned.map(x=>x.id).sort(),expected);
 check(after.build?.id===found.id,'accepted_build_changed');
 const result={schemaVersion:1,status:'OWNER_ONLY_TESTFLIGHT_DELIVERED',buildNumber:BUILD,version:VERSION,buildId:found.id,
  sourceCommit:SOURCE,ipaSha256:IPA_HASH,audience:after.audience,processingState:'VALID',buildAudienceType:'INTERNAL_ONLY',
  internalBuildState:state,individualTesters:0,appleUploads:1,newSignedBuilds:0,completedAt:new Date().toISOString(),deviceQualified:false,releaseReady:false};
 saveReceipt('delivery',result);return result;
}
async function main(){
 const mode=process.argv[2];check(process.argv.length===3&&['--inspect','--prepare','--deliver'].includes(mode),'wrong_mode');
 const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim(),commit=git('rev-parse','HEAD');
 validateContext(process.env,commit,git('rev-parse','HEAD^'),resolve('.'));
 check(digest(readFileSync(RECEIPT))===RECEIPT_HASH,'signed_receipt_changed');
 const client=createClient(createTransport());
 if(mode==='--prepare'){
  stage='prepare_challenge';const current=await inventory(client);requireNewBuild(current.builds);
  const c=prepareRunnerChallenge(commit,BUILD,IPA_HASH);
  console.log('OWNER_PUBLIC_CHALLENGE '+JSON.stringify(c));return;
 }
 if(mode==='--inspect'){
  stage='read_only_inventory';const current=await inventory(client);let target=null;
  if(current.build){const d=await details(client,current.build.id);target={id:d.build.id,internalBuildState:d.beta.attributes.internalBuildState};}
  const report={schemaVersion:1,status:'READ_ONLY_OWNER_INVENTORY_VERIFIED',deliveryCommit:commit,sourceCommit:SOURCE,
   audience:current.audience,builds:current.builds.map(b=>({id:b.id,version:b.attributes.version,processingState:b.attributes.processingState})),
   targetBuildPresent:!!target,target,appleUploads:0,mutations:0,checkedAt:new Date().toISOString()};
  save('inspection',report);console.log(JSON.stringify(report));return;
 }
 check(!existsSync(OUT),'previous_delivery_output_present');
 const result=await executeDelivery(client,{
  artifact:async()=>{
   const key=await receive(commit,BUILD,IPA_HASH,BRANCH);
   try{
    const bytes=recoverArtifact(key.toString('base64'),readEncryptedArtifact());
    validateArtifact(readFileSync(RECEIPT),bytes);
    writeFileSync(IPA,bytes,{flag:'wx',mode:0o600});
   }finally{key.fill(0)}
  },
  verifyPackage:()=>execFileSync('python3',['scripts/verify-staging-341-artifact.py',IPA],{stdio:['ignore','pipe','pipe'],timeout:90000}),
  upload:()=>execFileSync('app-store-connect',['publish','--path',IPA,'--enable-package-validation','--altool-retries','1','--no-color'],
   {stdio:['ignore','pipe','pipe'],timeout:15*60*1000,maxBuffer:8*1024*1024}),
 });
 result.deliveryCommit=commit;save('delivery',result);console.log(JSON.stringify(result));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){main().catch(error=>{
 const reason=/^[a-z_]+(?:_\d{3})?$/.test(error.message)?error.message:'verification_failed';
 const result={status:'STAGING_341_DELIVERY_STOPPED',stage,buildNumber:BUILD,reason};save('failure',result);console.error(JSON.stringify(result));process.exitCode=1;
});}

