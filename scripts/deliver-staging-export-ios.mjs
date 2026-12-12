// Temporary, manually selected delivery of one internal staging build.
import assert from 'node:assert/strict';
import {createPrivateKey,sign} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {BUNDLE,QUALIFIED_SOURCE,validateCI,digest} from './build-staging-export-ios.mjs';

export const APP='6845691284';
export const GROUP='2f3e2ef0-55a6-44d1-a590-dad6a6f1cec7';
export const GROUP_NAME='SOLAPATH Staging - Owner';
export const BUILD=293;
const BASE='42fea1ed50e394848340463b5e9f06dd3ba07a16';
const ORIGIN='https://api.appstoreconnect.apple.com';
const OUT='staging-export-delivery';
const IPA='verified-staging-export/SOLAPATH-Staging-Export.ipa';
const json=path=>JSON.parse(readFileSync(path,'utf8'));
const git=(...args)=>execFileSync('git',args,{stdio:['ignore','pipe','pipe']}).toString().trim();
let stage='context';
const pause=ms=>new Promise(done=>setTimeout(done,ms));
const uuid=value=>typeof value==='string'&&/^[0-9a-f-]{36}$/i.test(value);

export function validateContext(env,commit,root,parent){
 validateCI(env,commit,root);
 assert.equal(env.SOLAPATH_STAGING_APPLE_ID,APP);
 assert.equal(env.PROJECT_BUILD_NUMBER,String(BUILD));
 assert.equal(parent,BASE);
}
export function validateAudience(app,groups,testers){
 assert.equal(app.type,'apps');assert.equal(app.id,APP);
 assert.equal(app.attributes.bundleId,BUNDLE);assert.equal(app.attributes.name,'SOLAPATH Staging');
 // No other groups can acquire automatic access to the upload.
 assert.equal(groups.length,1);
 const group=groups[0];assert.equal(group.type,'betaGroups');assert.equal(group.id,GROUP);
 assert.equal(group.attributes.name,GROUP_NAME);assert.equal(group.attributes.isInternalGroup,true);
 assert.equal(group.attributes.hasAccessToAllBuilds,false);
 assert.ok(group.attributes.publicLinkEnabled===false||group.attributes.publicLinkEnabled==null);
 assert.equal(testers.length,1);assert.equal(testers[0].type,'betaTesters');assert.ok(uuid(testers[0].id));
 return {appId:APP,bundleId:BUNDLE,groupId:GROUP,groupName:GROUP_NAME,testerCount:1,
  testerIdSha256:digest(testers[0].id),internalOnly:true,automaticDistribution:false};
}
export function validateReceipt(receipt,bytes,commit){
 assert.equal(receipt.status,'SIGNED_INTERNAL_IPA_VERIFIED_NOT_UPLOADED');
 assert.equal(receipt.sourceCommit,commit);assert.equal(receipt.qualifiedExportSource,QUALIFIED_SOURCE);
 assert.equal(receipt.bundleId,BUNDLE);assert.equal(receipt.buildNumber,BUILD);
 for(const key of ['keyAcceptanceVerified','nativeCompileVerified','signedIpaVerified'])assert.equal(receipt[key],true);
 assert.equal(receipt.deviceQualified,false);assert.equal(receipt.releaseReady,false);
 assert.equal(receipt.ipaSha256,digest(bytes));
}
export function validateBuild(build,app,version){
 assert.equal(build.type,'builds');assert.ok(uuid(build.id));
 assert.equal(build.attributes.version,String(BUILD));assert.equal(build.attributes.processingState,'VALID');
 assert.equal(build.attributes.expired,false);assert.equal(build.attributes.buildAudienceType,'INTERNAL_ONLY');
 assert.equal(build.attributes.usesNonExemptEncryption,false);
 assert.equal(app.type,'apps');assert.equal(app.id,APP);assert.equal(app.attributes.bundleId,BUNDLE);
 assert.equal(version.type,'preReleaseVersions');assert.equal(version.attributes.version,'0.3.1');
 assert.equal(version.attributes.platform,'IOS');
}
export function validateRequest(method,path,body,buildId){
 assert.ok(path.startsWith('/v1/')&&!path.includes('..')&&!path.includes('#'));
 if(method==='GET'){assert.equal(body,undefined);return;}
 assert.equal(method,'POST');assert.ok(uuid(buildId));
 assert.equal(path,`/v1/betaGroups/${GROUP}/relationships/builds`);
 assert.deepEqual(body,{data:[{type:'builds',id:buildId}]});
}
export function makeToken(env,now=Math.floor(Date.now()/1000)){
 const key=createPrivateKey(env.APP_STORE_CONNECT_PRIVATE_KEY);
 assert.equal(key.asymmetricKeyType,'ec');assert.equal(key.asymmetricKeyDetails.namedCurve,'prime256v1');
 assert.ok(uuid(env.APP_STORE_CONNECT_ISSUER_ID));assert.match(env.APP_STORE_CONNECT_KEY_IDENTIFIER,/^[A-Z0-9]{10}$/);
 const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
 const payload=encode({alg:'ES256',kid:env.APP_STORE_CONNECT_KEY_IDENTIFIER,typ:'JWT'})+'.'+
  encode({iss:env.APP_STORE_CONNECT_ISSUER_ID,iat:now-5,exp:now+240,aud:'appstoreconnect-v1'});
 return payload+'.'+sign('sha256',Buffer.from(payload),{key,dsaEncoding:'ieee-p1363'}).toString('base64url');
}
async function api(method,path,body,buildId){
 validateRequest(method,path,body,buildId);
 const response=await fetch(ORIGIN+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),
  headers:{Authorization:'Bearer '+makeToken(process.env),'Content-Type':'application/json'},
  body:body===undefined?undefined:JSON.stringify(body)});
 if(!response.ok)throw new Error('apple_http_'+response.status);
 return response.status===204?null:await response.json();
}
async function list(path){
 const response=await api('GET',path);assert.ok(Array.isArray(response.data));
 assert.ok(!response.links?.next,'Unexpected paginated inventory');return response.data;
}
async function audience(){
 const [app,groups,testers]=await Promise.all([
  api('GET',`/v1/apps/${APP}`),list(`/v1/apps/${APP}/betaGroups?limit=200`),
  list(`/v1/betaGroups/${GROUP}/relationships/betaTesters?limit=200`)]);
 return validateAudience(app.data,groups,testers);
}
async function matchingBuilds(){return list(`/v1/builds?filter[app]=${APP}&filter[version]=${BUILD}&limit=200`);}
function save(name,value){mkdirSync(OUT,{recursive:true});writeFileSync(`${OUT}/${name}.json`,JSON.stringify(value,null,2)+'\n');}
async function main(mode){
 const commit=git('rev-parse','HEAD');
 validateContext(process.env,commit,resolve('.'),git('rev-parse','HEAD^'));
 const currentAudience=await audience();
 if(mode==='--preflight'){
  stage='preflight';assert.equal((await matchingBuilds()).length,0,'Build already exists');
  save('preflight',{sourceCommit:commit,buildNumber:BUILD,checkedAt:new Date().toISOString(),audience:currentAudience});
  console.log(JSON.stringify({status:'OWNER_ONLY_PREFLIGHT_PASSED',buildNumber:BUILD,...currentAudience}));return;
 }
 assert.equal(mode,'--deliver');stage='verified_ipa';
 const before=json(`${OUT}/preflight.json`),receipt=json('verified-staging-export/verification.json');
 assert.equal(before.sourceCommit,commit);assert.equal(before.buildNumber,BUILD);
 assert.ok(Date.now()-Date.parse(before.checkedAt)<45*60*1000);
 assert.deepEqual(currentAudience,before.audience);
 validateReceipt(receipt,readFileSync(IPA),commit);
 assert.equal((await matchingBuilds()).length,0,'Build already exists');
 stage='upload';
 save('progress',{status:'UPLOAD_STARTED',sourceCommit:commit,buildNumber:BUILD,ipaSha256:receipt.ipaSha256});
 // Upload one verified IPA. No review submission, new testers, or App Store release.
 execFileSync('app-store-connect',['publish','--path',IPA,'--enable-package-validation','--altool-retries','1','--no-color'],
  {stdio:'inherit',timeout:15*60*1000,env:process.env});
 save('progress',{status:'UPLOAD_ACCEPTED_PROCESSING',sourceCommit:commit,buildNumber:BUILD,ipaSha256:receipt.ipaSha256});
 stage='processing';let build;
 for(let attempt=0;attempt<80;attempt++){
  const matches=await matchingBuilds();assert.ok(matches.length<=1);
  if(matches.length){
   build=matches[0];assert.ok(!['FAILED','INVALID'].includes(build.attributes.processingState));
   if(build.attributes.processingState==='VALID')break;
  }
  console.log(JSON.stringify({status:'WAITING_FOR_APPLE_PROCESSING',buildNumber:BUILD,attempt:attempt+1}));
  await pause(15000);
 }
 assert.ok(build&&build.attributes.processingState==='VALID','Apple processing still pending');
 const [app,version]=await Promise.all([api('GET',`/v1/builds/${build.id}/app`),api('GET',`/v1/builds/${build.id}/preReleaseVersion`)]);
 validateBuild(build,app.data,version.data);
 stage='owner_assignment';assert.deepEqual(await audience(),before.audience);
 assert.equal((await list(`/v1/builds/${build.id}/individualTesters?limit=200`)).length,0);
 const existing=await list(`/v1/betaGroups/${GROUP}/relationships/builds?limit=200`);
 assert.ok(!existing.some(item=>item.id===build.id),'Unexpected prior assignment');
 await api('POST',`/v1/betaGroups/${GROUP}/relationships/builds`,{data:[{type:'builds',id:build.id}]},build.id);
 stage='verify_delivery';let detail;
 for(let attempt=0;attempt<12;attempt++){
  detail=(await api('GET',`/v1/builds/${build.id}/buildBetaDetail`)).data;
  if(detail.attributes.internalBuildState==='IN_BETA_TESTING')break;
  await pause(10000);
 }
 assert.equal(detail.attributes.internalBuildState,'IN_BETA_TESTING');
 assert.deepEqual(await audience(),before.audience);
 const assigned=await list(`/v1/betaGroups/${GROUP}/relationships/builds?limit=200`);
 assert.equal(assigned.filter(item=>item.type==='builds'&&item.id===build.id).length,1);
 assert.equal((await list(`/v1/builds/${build.id}/individualTesters?limit=200`)).length,0);
 const result={schemaVersion:1,status:'OWNER_ONLY_TESTFLIGHT_DELIVERED',sourceCommit:commit,
  qualifiedExportSource:QUALIFIED_SOURCE,buildNumber:BUILD,version:'0.3.1',buildId:build.id,
  ipaSha256:receipt.ipaSha256,audience:before.audience,processingState:'VALID',internalBuildState:'IN_BETA_TESTING',
  completedAt:new Date().toISOString(),deviceQualified:false,releaseReady:false};
 save('delivery',result);console.log(JSON.stringify(result));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 main(process.argv[2]).catch(error=>{
  // Never print credentials, raw API responses, or tester personal information.
  const status={status:'DELIVERY_STOPPED',stage,buildNumber:BUILD,
   reason:/^apple_http_\d{3}$/.test(error.message)?error.message:'verification_failed'};
  save('failure',status);console.error(JSON.stringify(status));process.exitCode=1;
 });
}
