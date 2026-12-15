// Exact one-owner app only, no production/staging mutation. Credentials stay on CI.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {makeToken} from './staging-apple-api-auth.mjs';
import {APP,BUNDLE,GROUP,BUILD,PRIOR,validateAudience,validateInventory,validateDetails,validateAssignment} from './integrated-physical-inventory.mjs';
import {validateSigned,validateDelivery} from './integrated-physical-receipts.mjs';
const output='out/integrated-physical-signing-evidence',sha=b=>createHash('sha256').update(b).digest('hex'),wait=ms=>new Promise(r=>setTimeout(r,ms));
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const base='/v1/builds?filter[app]='+APP+'&limit=200';
const paths=[`/v1/apps/${APP}`,`/v1/apps/${APP}/betaGroups?limit=200`,`/v1/betaGroups/${GROUP}/betaTesters?limit=200`,`/v1/betaGroups/${GROUP}/relationships/builds?limit=200`,base];
export function requestAllowed(method,path,body,id){
 if(method==='GET'){check(body===undefined&&[...paths,...(uuid(id)?['','/app','/preReleaseVersion','/individualTesters?limit=200','/buildBetaDetail'].map(x=>'/v1/builds/'+id+x):[])].includes(path),'unapproved_read');return}
 validateAssignment(method,path,body,id);
}
export function clientFor(fetcher=fetch,token=()=>makeToken(process.env),pause=wait){
 async function api(method,path,body,id){
  requestAllowed(method,path,body,id);
  for(let i=0;i<3;i++){
   let r;try{r=await fetcher('https://api.appstoreconnect.apple.com'+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token(),'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)})}
   catch{if(method==='GET'&&i<2){await pause(1000*(i+1));continue}throw Error(method==='POST'?'assignment_uncertain':'apple_transport_failed')}
   if(!r.ok){if(method==='GET'&&i<2&&(r.status===429||r.status>=500)){await pause(1000*(i+1));continue}throw Error('apple_http_'+r.status)}
   if(r.status===204)return null;
   let data;try{data=await r.text()}catch{throw Error('apple_response_unavailable')}
   check(Buffer.byteLength(data)<2*1024*1024,'apple_response_limit');
   try{return JSON.parse(data)}catch{throw Error('apple_response_invalid')}
  }
 }
 return {api,one:async(path,id)=>(await api('GET',path,undefined,id)).data,list:async(path,id)=>{const r=await api('GET',path,undefined,id);check(Array.isArray(r.data)&&!r.links?.next,'paginated_or_invalid_inventory');return r.data}};
}
async function inventory(c){
 const [app,groups,testers,assigned,builds]=await Promise.all([c.one(paths[0]),...paths.slice(1).map(p=>c.list(p))]);
 return {audience:validateAudience(app,groups,testers),assigned,builds};
}
async function details(c,id,number,testing){
 const root='/v1/builds/'+id;
 const [b,a,v,t,beta]=await Promise.all([c.one(root,id),c.one(root+'/app',id),c.one(root+'/preReleaseVersion',id),c.list(root+'/individualTesters?limit=200',id),c.one(root+'/buildBetaDetail',id)]);
 validateDetails(b,a,v,t,beta,id,number,testing);
}
async function verifyPrior(c){for(let i=0;i<PRIOR.length;i++)await details(c,PRIOR[i],String(i+1),true)}
function save(name,value){writeFileSync(output+'/'+name+'.json',JSON.stringify(value,null,2)+'\n');console.log(JSON.stringify(value))}
function context(){
 const source=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
 check(process.env.CM_BRANCH==='codex/a17-integrated-physical-sign'&&process.env.CM_COMMIT===source&&process.env.FIXTURE_REVIEWED_COMMIT===source&&process.env.CM_BUILD_DIR===resolve('.')&&!process.env.CM_TAG&&!process.env.CM_PULL_REQUEST_NUMBER&&!process.env.GITHUB_ACTIONS,'wrong_context');
 return source;
}
async function main(){
 const [mode,ipa]=process.argv.slice(2),source=context(),c=clientFor();
 check(['preflight','deliver'].includes(mode),'wrong_mode');
 const before=await inventory(c);validateInventory(before.builds,before.assigned);await verifyPrior(c);
 if(mode==='preflight'){save('preflight',{status:'FIXTURE_OWNER_PREFLIGHT_PASSED',sourceCommit:source,audience:before.audience,priorBuildIds:[...PRIOR],nextBuildNumber:6,appleUploads:0,appleAssignments:0});return}
 const prep=JSON.parse(readFileSync(output+'/preflight.json','utf8')),signed=JSON.parse(readFileSync(output+'/signed.json','utf8'));
 assert.deepEqual(prep,{status:'FIXTURE_OWNER_PREFLIGHT_PASSED',sourceCommit:source,audience:before.audience,priorBuildIds:[...PRIOR],nextBuildNumber:6,appleUploads:0,appleAssignments:0});
 validateSigned(signed,source);check(sha(readFileSync(ipa))===signed.ipaSha256,'ipa_digest_mismatch');
 save('progress',{status:'FIXTURE_UPLOAD_STARTED',sourceCommit:source,ipaSha256:signed.ipaSha256,buildNumber:6});
 try{execFileSync('app-store-connect',['publish','--path',ipa,'--enable-package-validation','--altool-retries','1','--no-color'],{stdio:['ignore','pipe','pipe'],timeout:15*60*1000,maxBuffer:8*1024*1024})}catch{throw Error('upload_uncertain_read_only_inventory_required')}
 save('progress',{status:'FIXTURE_UPLOAD_ACCEPTED',sourceCommit:source,ipaSha256:signed.ipaSha256,buildNumber:6});
 let newId;
 for(let i=0;i<70;i++){
  const bs=await c.list(base),prior=bs.filter(b=>PRIOR.includes(b.id)),extra=bs.filter(b=>!PRIOR.includes(b.id));
  validateInventory(prior,before.assigned);
  check(extra.length<=1,'unexpected_build_inventory');
  if(extra.length){const b=extra[0];check(uuid(b.id)&&b.type==='builds'&&b.attributes?.version===BUILD&&!['FAILED','INVALID'].includes(b.attributes.processingState),'unexpected_processed_build');if(newId)check(newId===b.id,'changed_new_build');newId=b.id;if(b.attributes.processingState==='VALID')break}
  await wait(15000);
 }
 check(newId,'apple_processing_pending');
 await details(c,newId,BUILD,false);
 const fresh=await inventory(c);assert.deepEqual(fresh.audience,before.audience);validateInventory(fresh.builds,fresh.assigned,'processed',newId);await verifyPrior(c);
 await c.api('POST',`/v1/betaGroups/${GROUP}/relationships/builds`,{data:[{id:newId,type:'builds'}]},newId);
 let state;for(let i=0;i<30;i++){state=(await c.one('/v1/builds/'+newId+'/buildBetaDetail',newId)).attributes?.internalBuildState;if(state==='IN_BETA_TESTING')break;await wait(10000)}
 check(state==='IN_BETA_TESTING','owner_availability_pending');
 await details(c,newId,BUILD,true);const after=await inventory(c);assert.deepEqual(after.audience,before.audience);validateInventory(after.builds,after.assigned,'assigned',newId);await verifyPrior(c);
 const d={status:'FIXTURE_OWNER_ONLY_TESTFLIGHT_DELIVERED',sourceCommit:source,buildNumber:6,version:'1.0',buildId:newId,priorBuildIds:[...PRIOR],priorBuildsPreserved:true,candidateOnly:true,ipaSha256:signed.ipaSha256,fixtureSha256:signed.manifest.fixtureSha256,audience:after.audience,processingState:'VALID',buildAudienceType:'INTERNAL_ONLY',internalBuildState:state,individualTesters:0,appleUploads:1,appleAssignments:1,realProviderCalls:0,physicalQualification:false,releaseReady:false};
 validateDelivery(signed,d,source);save('delivery',d);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{const reason=/^[a-z_]+(?:_\d{3})?$/.test(e.message)?e.message:'fixture_verification_failed';try{save('failure',{status:'FIXTURE_SIGN_DELIVERY_STOPPED',reason,sourceCommit:process.env.CM_COMMIT})}catch{console.log(JSON.stringify({status:'FIXTURE_SIGN_DELIVERY_STOPPED',reason}))}process.exitCode=1});
