import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
export const APP='6a873baf8b77c8db0eea5054', REPO='rodriguezdiego326-max/the-way-app',
 BRANCH='codex/a17-fixture-protection-creation-sign', CONTROL='codex/a17-fixture-protection-creation-sign-control',
 COMMIT='3391adbed23a38101eaa8446f3dcbe94012a9e8f', WORKFLOW='solapath-a17-fixture-protection-creation-sign',
 LABEL='a17-fixture-protection-creation-sign-20261215', TARGET='org.solapath.fixture.audioprotection';
const HEX=/^[0-9a-f]{24}$/, TERMINAL=new Set(['finished','failed','canceled','timeout','skipped']);
const check=(ok,m)=>{if(!ok)throw Error(m)};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const emit=o=>console.log(JSON.stringify(o));
const save=(name,value)=>{mkdirSync('out/fixture-protection-creation-sign-controller',{recursive:true});writeFileSync('out/fixture-protection-creation-sign-controller/'+name+'.json',JSON.stringify(value,null,2)+'\n');emit(value)};
export const payload=()=>({workflow_id:WORKFLOW,branch:BRANCH,inputs:{reviewed_commit:COMMIT},labels:[LABEL],ssh_access_enabled:false});
export function apiFor(token,fetcher=fetch){
 check(typeof token==='string'&&token.length>8&&!/[\r\n]/.test(token),'missing_token');
 return async(method,path,body)=>{
  check(path.startsWith('/api/v3/')&&!/[#\r\n]/.test(path)&&!path.includes('..')&&['GET','POST'].includes(method),'wrong_api_path');
  check(method!=='POST'||(path==='/api/v3/apps/'+APP+'/builds'&&JSON.stringify(body)===JSON.stringify(payload())),'wrong_post');
  let r;try{r=await fetcher('https://codemagic.io'+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{'Content-Type':'application/json','x-auth-token':token},body:body?JSON.stringify(body):undefined})}catch{throw Error(method==='POST'?'launch_uncertain':'transport_failed')}
  check(r.ok&&(method!=='POST'||r.status===202),'api_http_'+r.status);
  let raw;try{raw=await r.text()}catch{throw Error(method==='POST'?'launch_uncertain':'read_failed')}
  check(Buffer.byteLength(raw)<4*1024*1024,'response_too_large');
  try{return JSON.parse(raw)}catch{throw Error(method==='POST'?'launch_uncertain':'invalid_json')}
 };
}
export function validApp(a){
 check(a?.id===APP&&a.team_id==='6a873b6283f29eaf6ae84119'&&a.archived===false&&['https://github.com/'+REPO,'https://github.com/'+REPO+'.git','git@github.com:'+REPO+'.git'].includes(a.repository?.url),'wrong_app');
 return a;
}
export function validBuild(b,id){
 check(HEX.test(id)&&b?.id===id&&b.app_id===APP&&b.workflow?.id===WORKFLOW&&b.workflow?.source==='file'&&!b.tag&&!b.pull_request&&!b.remote_access_enabled,'wrong_build');
 if(b.branch!=null)check(b.branch===BRANCH,'wrong_branch');
 if(b.commit?.hash!=null)check(b.commit.hash===COMMIT,'wrong_commit');
 if(TERMINAL.has(b.status))check(b.branch===BRANCH&&b.commit?.hash===COMMIT,'unverified_terminal');
 return b;
}
export function existing(x){
 check(Array.isArray(x.data)&&!x.cursor&&x.data.length<=1,'ambiguous_inventory');
 return x.data.length?validBuild(x.data[0],x.data[0].id):null;
}
const SHA=/^[0-9a-f]{64}$/;
export const PRIOR_IDS=Object.freeze(['bf532283-ba41-4be1-be3d-7b56dd0996c3','8d7b4429-0f8d-48a9-b1bc-93698649a19d','fe6d2e71-499f-4991-a491-ddd4b2def36e','bd513a00-e20f-4795-9559-9e59a9d5374e']);
export function generatedHash(source,cache,fixture){const path=new URL('../tests/audio-protection-hardware/ProtectionFixtureCreationCandidate.swift',import.meta.url);const src=readFileSync(path,'utf8');check(createHash('sha256').update(src).digest('hex')==='7097a543fd86cf6c90fefbd3697de2e7673cffe3c9d1344ceea62d2dce0036fe','creation_harness_changed');return createHash('sha256').update(src.replaceAll('SOURCE_COMMIT_PLACEHOLDER',source).replaceAll('CACHE_SHA_PLACEHOLDER',cache).replaceAll('FIXTURE_SHA_PLACEHOLDER',fixture)).digest('hex')}
const keys=(o,k)=>o&&Object.keys(o).sort().join(',')===k.split(',').sort().join(',');
const GROUP='93be9bb0-5d06-452d-9916-3f547abbec96',APPLE='6847428040';
export function validateReceipts(s,d){
 check(keys(s,'sourceCommit,bundleId,qualifiedCreationSource,candidateHarnessSha256,candidateCacheSha256,candidateOnly,shippingCacheByteIdenticalInCandidateBinary,priorShippingCacheSha256,fixtureSha256,generatedHarnessSha256,projectSha256,privacyManifestSha256,buildNumber,version,teamId,ipaSha256,signedExecutableSha256,signedInternalOnly,unsignedApplicationPackageVerified,privacyManifestVerified,existingDistributionCertificateMatched,certSha256,creationProtectedFileCandidate,directoryProtectionClaimed,physicalQualification,lockEnforcementVerified,shareVerified,releaseReady,realProviderCalls')&&s?.sourceCommit===COMMIT&&s.bundleId===TARGET&&s.buildNumber===5&&s.qualifiedCreationSource==="56f6cdc68259bebe2da30df43b783f9dda61f9de"&&s.candidateHarnessSha256==="7097a543fd86cf6c90fefbd3697de2e7673cffe3c9d1344ceea62d2dce0036fe"&&s.candidateCacheSha256==="333a7bae45eaa88fbddfa68d0e9d6f0f6bc2fa889f748d0b666aa51d314f04fd"&&s.candidateOnly===true&&s.shippingCacheByteIdenticalInCandidateBinary===false&&s.certSha256==="2e902ea4eb6e1ac1d492c48328d1d7613133ac9ac214e3e50f587a77fbaa9df1"&&s.privacyManifestSha256==="37f23fa7aabe84ee3c9a1f162c2c036612e5142aa6e3ce1dfc711161572d3131"&&s.projectSha256==="f930350d91f0fb1a806fe6e732deccaf2c2b343385e5a12c6e6b05cead3a3c80"&&s.version==='1.0'&&s.teamId==='7WQC9DJXPS'&&s.priorShippingCacheSha256==='5b989bf03645efdaadfe45c056e1e9ace636da3e7c0683eb6615cfdd1fa86d8f'&&s.signedInternalOnly===true&&s.unsignedApplicationPackageVerified===true&&s.privacyManifestVerified===true&&s.existingDistributionCertificateMatched===true&&s.creationProtectedFileCandidate===true&&s.directoryProtectionClaimed===false&&s.physicalQualification===false&&s.lockEnforcementVerified===false&&s.shareVerified===false&&s.releaseReady===false&&s.realProviderCalls===0&&s.generatedHarnessSha256===generatedHash(s.sourceCommit,s.candidateCacheSha256,s.fixtureSha256)&&['ipaSha256','fixtureSha256','signedExecutableSha256','generatedHarnessSha256','privacyManifestSha256','certSha256','projectSha256'].every(k=>SHA.test(s[k])),'invalid_signed_receipt');
 check(keys(d,'status,sourceCommit,buildNumber,version,buildId,priorBuildIds,priorBuildsPreserved,candidateOnly,candidateCacheSha256,ipaSha256,fixtureSha256,audience,processingState,buildAudienceType,internalBuildState,individualTesters,appleUploads,appleAssignments,realProviderCalls,creationProtectedFileCandidate,directoryProtectionClaimed,shippingCacheByteIdenticalInCandidateBinary,physicalQualification,releaseReady')&&d?.status==='FIXTURE_OWNER_ONLY_TESTFLIGHT_DELIVERED'&&d.sourceCommit===COMMIT&&d.buildNumber===5&&JSON.stringify(d.priorBuildIds)===JSON.stringify(PRIOR_IDS)&&!PRIOR_IDS.includes(d.buildId)&&d.priorBuildsPreserved===true&&d.candidateOnly===true&&d.candidateCacheSha256===s.candidateCacheSha256&&d.version==='1.0'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(d.buildId)&&d.ipaSha256===s.ipaSha256&&d.fixtureSha256===s.fixtureSha256&&d.processingState==='VALID'&&d.buildAudienceType==='INTERNAL_ONLY'&&d.internalBuildState==='IN_BETA_TESTING'&&d.individualTesters===0&&d.appleUploads===1&&d.appleAssignments===1&&d.realProviderCalls===0&&d.creationProtectedFileCandidate===true&&d.directoryProtectionClaimed===false&&d.shippingCacheByteIdenticalInCandidateBinary===false&&d.physicalQualification===false&&d.releaseReady===false,'invalid_delivery_receipt');
 const a=d.audience;check(keys(a,'appId,bundleId,groupId,internalOnly,automaticDistribution,testerCount,testerIdSha256')&&a?.appId===APPLE&&a.bundleId===TARGET&&a.groupId===GROUP&&a.internalOnly===true&&a.automaticDistribution===false&&a.testerCount===1&&a.testerIdSha256==="7d828f6c4e4ca59d4f73986811cfbca900e1412f08cc3199cf1ce9faace015fa",'invalid_audience_receipt');
 return {signed:s,delivery:d};
}
export function extract(log){
 const rows=[];
 for(const line of String(log??'').split('\n')){
   if(!line.startsWith('{'))continue;
   let r;try{r=JSON.parse(line)}catch{continue}
   if(r.status==='FIXTURE_OWNER_ONLY_TESTFLIGHT_DELIVERED'||r.signedInternalOnly===true)rows.push(r);
 }
 return rows;
}
export function distinct(rows){return [...new Map(rows.map(r=>[JSON.stringify(r),r])).values()]}
async function run(){
 check(process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_REPOSITORY===REPO&&process.env.GITHUB_REF==='refs/heads/'+CONTROL&&process.env.GITHUB_EVENT_NAME==='push','wrong_runner');
 const api=apiFor(process.env.CODEMAGIC_API_TOKEN);
 const app=validApp((await api('GET','/api/v3/apps/'+APP)).data);
 const query=new URLSearchParams({app_id:APP,branch:BRANCH,workflow_id:WORKFLOW,page_size:'100'});
 const root='/api/v3/teams/'+app.team_id+'/builds?';
 const prior=existing(await api('GET',root+query));
 let id;
 if(prior){id=prior.id;emit({status:'RESUMING_ONLY_EXISTING_SIGNING',buildId:id})}
 else{
  const ref=execFileSync('git',['ls-remote','--exit-code','origin','refs/heads/'+BRANCH],{encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']}).trim().split(/\s/)[0];
  check(ref===COMMIT,'branch_changed');
  save('state',{status:'FIXTURE_SIGN_LAUNCH_ATTEMPTED',sourceCommit:COMMIT});
  const r=await api('POST','/api/v3/apps/'+APP+'/builds',payload());
  id=r.data?.id;check(HEX.test(id),'launch_uncertain');
  save('state',{status:'BUILD_ACCEPTED',buildId:id,sourceCommit:COMMIT});
 }
 let last,done=0;const end=Date.now()+62*60000;
 while(Date.now()<end){
  const b=validBuild((await api('GET','/api/v3/builds/'+id)).data,id);
  if(b.status!==last){emit({status:'FIXTURE_SIGN_BUILD_STATUS',buildId:id,buildStatus:b.status});last=b.status}
  if(TERMINAL.has(b.status)){
   if(b.status!=='finished'){save('terminal',{status:'FIXTURE_SIGNING_TERMINAL_STOPPED',buildId:id,buildStatus:b.status,sourceCommit:COMMIT,readOnlyAppleInventoryRequiredBeforeRetry:true});throw Error('signing_build_'+b.status)}
   const actions=await api('GET','/api/v3/builds/'+id+'/actions?page_size=100');
   check(Array.isArray(actions.data)&&actions.total_pages<=1,'incomplete_actions');
   const rows=[];
   for(const a of actions.data.filter(a=>a.type==='script'&&a.finished_at)){
    check(/^[A-Za-z0-9_-]+$/.test(a.id),'invalid_action');
    const l=(await api('GET','/api/v3/builds/'+id+'/actions/'+encodeURIComponent(a.id)+'/log?max_bytes=65536')).data;
    if(l?.state==='available')rows.push(...extract(l.text));
   }
   const signed=distinct(rows.filter(r=>r.signedInternalOnly===true)),delivery=distinct(rows.filter(r=>r.status==='FIXTURE_OWNER_ONLY_TESTFLIGHT_DELIVERED'));
   check(signed.length<=1&&delivery.length<=1,'ambiguous_receipts');
   if(signed.length===1&&delivery.length===1){save('verified',{...validateReceipts(signed[0],delivery[0]),codemagicBuildId:id,buildStatus:b.status});return}
   if(++done>12)throw Error('missing_verified_receipt');
  }
  await wait(10000);
 }
 throw Error('monitor_timeout_preserve_existing_run');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)run().catch(e=>{const s=/^[a-z_]+(?:_\d{3})?$/.test(e.message)?e.message:'sign_controller_stopped';save('failure',{status:'FIXTURE_SIGN_CONTROLLER_STOPPED',reason:s,sourceCommit:COMMIT});process.exitCode=1});
