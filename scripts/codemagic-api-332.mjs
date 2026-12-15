import {readFileSync,writeFileSync,mkdirSync,appendFileSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export const APP='6a873baf8b77c8db0eea5054';
export const REPOSITORY='rodriguezdiego326-max/the-way-app';
export const BRANCH='codex/staging-341-transfer';
export const CONTROL_BRANCH='codex/codemagic-api-332';
export const COMMIT='d8ace1525e2aa868358c0617bd588c449da313ee';
export const IPA='9177f7b61ed6e5568408a91939d4d99866ab35cb28a8e4660b4e4bdde7c7841e';
export const WORKFLOWS={inspect:'solapath-staging-341-inspection',deliver:'solapath-staging-341-owner-delivery'};
// API v3 server from https://codemagic.io/api/v3/schema/openapi.json.
const ORIGIN='https://codemagic.io',OUT='out/codemagic-api-332',REQUEST='.github/codemagic-332-request.json';
const COMPLETE=new Set(['finished','failed','canceled','timeout','skipped']);
const HEX=/^[a-f0-9]{24}$/;
const check=(ok,message)=>{if(!ok)throw Error(message);};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const save=(name,value)=>{mkdirSync(OUT,{recursive:true});writeFileSync(OUT+'/'+name+'.json',JSON.stringify(value,null,2)+'\n');};
const emit=value=>console.log(JSON.stringify(value));
const output=(name,value)=>{if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,name+'='+value+'\n');};

export function validateRequest(r){
 check(r&&Object.keys(r).every(k=>['schemaVersion','operation','requestId','existingBuildId'].includes(k))&&
  r.schemaVersion===1&&['offline','inspect','deliver'].includes(r.operation)&&
  /^[a-z0-9-]{8,64}$/.test(r.requestId)&&
  (r.existingBuildId===undefined||HEX.test(r.existingBuildId)),'invalid_launcher_request');
 return r;
}
export function startPayload(operation,requestId){
 validateRequest({schemaVersion:1,operation,requestId});
 check(Object.hasOwn(WORKFLOWS,operation),'offline_request_has_no_build');
 return {workflow_id:WORKFLOWS[operation],branch:BRANCH,inputs:{reviewed_commit:COMMIT},
  labels:['solapath-owner-341',requestId+'-'+operation],ssh_access_enabled:false};
}
export function validateApp(app){
 check(app?.id===APP&&HEX.test(app.team_id)&&app.archived===false&&
  ['https://github.com/'+REPOSITORY,'https://github.com/'+REPOSITORY+'.git','git@github.com:'+REPOSITORY+'.git']
   .includes(app.repository?.url),'wrong_codemagic_app');
 return app;
}
export function validateBuild(build,operation,id){
 check(HEX.test(id)&&build?.id===id&&build.app_id===APP&&build.workflow?.id===WORKFLOWS[operation]&&
  build.workflow?.source==='file','wrong_codemagic_build');
 if(build.branch!=null)check(build.branch===BRANCH,'wrong_build_branch');
 check(!build.tag&&!build.pull_request&&!build.remote_access_enabled,'unexpected_build_context');
 if(build.commit?.hash!=null)check(build.commit.hash===COMMIT,'wrong_build_commit');
 if(COMPLETE.has(build.status))check(build.branch===BRANCH&&build.commit?.hash===COMMIT,'unverified_completed_commit');
 return build;
}
export function validateChallenge(c){
 check(c&&Object.keys(c).sort().join(',')==='build,commit,ipa,pub'&&c.commit===COMMIT&&c.build===341&&
  c.ipa===IPA&&/^[A-Za-z0-9_-]{563}$/.test(c.pub),'invalid_owner_challenge');
 return c;
}
export function extractEvidence(text){
 const evidence={},diagnostic=[];
 for(const line of String(text??'').split('\n')){
  if(/OWNER_ENVELOPE_AUTHENTICATED|EXISTING_SIGNED_BUILD341_IPA_REJECTED|Traceback|AssertionError|verify-staging-341-artifact[.]py|wrong_encrypted_artifact|artifact_hash_mismatch/.test(line)){
   diagnostic.push(line.trim().slice(0,500));
  }
  if(line.startsWith('OWNER_PUBLIC_CHALLENGE ')){
   evidence.challenge=validateChallenge(JSON.parse(line.slice('OWNER_PUBLIC_CHALLENGE '.length)));
  }
  if(!line.startsWith('{'))continue;
  let r;try{r=JSON.parse(line)}catch{continue}
  if(r.status==='READ_ONLY_OWNER_INVENTORY_VERIFIED'){
   check(r.deliveryCommit===COMMIT&&r.sourceCommit==='dcce1576e98d285108e8fa50bd764635408c8636'&&
    r.appleUploads===0&&r.mutations===0,'invalid_inspection_receipt');
   evidence.inspection={status:r.status,deliveryCommit:r.deliveryCommit,sourceCommit:r.sourceCommit,
    targetBuildPresent:r.targetBuildPresent,target:r.target,appleUploads:0,mutations:0,checkedAt:r.checkedAt};
  }
  if(r.status==='OWNER_ONLY_TESTFLIGHT_DELIVERED'){
   check(r.deliveryCommit===COMMIT&&r.buildNumber===341&&r.ipaSha256===IPA&&r.processingState==='VALID'&&
    r.internalBuildState==='IN_BETA_TESTING'&&r.buildAudienceType==='INTERNAL_ONLY'&&r.appleUploads===1&&
    r.individualTesters===0&&r.audience?.testerCount===1&&r.audience?.internalOnly===true&&
    r.audience?.automaticDistribution===false,'invalid_delivery_receipt');
   evidence.delivery={status:r.status,buildNumber:341,buildId:r.buildId,deliveryCommit:COMMIT,
    sourceCommit:r.sourceCommit,ipaSha256:IPA,processingState:r.processingState,internalBuildState:r.internalBuildState,
    buildAudienceType:r.buildAudienceType,testerCount:1,individualTesters:0,appleUploads:1,completedAt:r.completedAt};
  }
  if(r.status==='STAGING_341_DELIVERY_STOPPED'){
   check(r.buildNumber===341&&/^[a-z_]+(?:_\d{3})?$/.test(r.reason)&&/^[a-z_]+$/.test(r.stage),'invalid_failure_receipt');
   evidence.failure={status:r.status,buildNumber:341,reason:r.reason,stage:r.stage};
  }
 }
 if(diagnostic.length)evidence.diagnostic={status:'SANITIZED_FAILURE_DIAGNOSTIC',
  lines:[...new Set(diagnostic)].slice(0,30)};
 return evidence;
}
export function createApi(token,{fetcher=fetch,pause=wait}={}){
 check(typeof token==='string'&&token.length>8&&!/[\r\n]/.test(token),'missing_codemagic_api_token');
 return async(method,path,body)=>{
  check(['GET','POST'].includes(method)&&path.startsWith('/api/v3/')&&!path.includes('..')&&
   !/[#\r\n]/.test(path),'invalid_api_request');
  check(method!=='POST'||path==='/api/v3/apps/'+APP+'/builds','unapproved_api_mutation');
  if(method==='POST'){
   check(Object.values(WORKFLOWS).includes(body?.workflow_id)&&body.branch===BRANCH&&
    body.inputs?.reviewed_commit===COMMIT&&Object.keys(body).sort().join(',')==='branch,inputs,labels,ssh_access_enabled,workflow_id'&&
    body.ssh_access_enabled===false,'unapproved_build_payload');
  }
  for(let attempt=0;attempt<3;attempt++){
   let response;
   try{response=await fetcher(ORIGIN+path,{method,redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{'Content-Type':'application/json','x-auth-token':token},
    body:body===undefined?undefined:JSON.stringify(body)});}
   catch{
    if(method==='GET'&&attempt<2){await pause(1500*(attempt+1));continue}
    throw Error(method==='POST'?'api_launch_uncertain':'api_transport_failed');
   }
   if(!response.ok){
    if(method==='GET'&&(response.status===429||response.status>=500)&&attempt<2){await pause(1500*(attempt+1));continue}
    throw Error('codemagic_http_'+response.status);
   }
   check(method!=='POST'||response.status===202,'api_launch_uncertain');
   let raw;try{raw=await response.text()}catch{throw Error(method==='POST'?'api_launch_uncertain':'api_response_unreadable')}
   check(Buffer.byteLength(raw)<4*1024*1024,'api_response_too_large');
   try{return JSON.parse(raw)}catch{throw Error(method==='POST'?'api_launch_uncertain':'api_response_invalid')}
  }
 };
}
export function selectExisting(list,operation){
 check(Array.isArray(list.data)&&!list.cursor,'incomplete_build_inventory');
 check(list.data.length<=1,'ambiguous_prior_request');
 return list.data[0]?validateBuild(list.data[0],operation,list.data[0].id):null;
}
function verifyBranch(){
 const value=execFileSync('git',['ls-remote','--exit-code','origin','refs/heads/'+BRANCH],
  {encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']}).trim().split(/\s/)[0];
 check(value===COMMIT,'delivery_branch_changed');
}
function validateRunner(){
 check(process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_REPOSITORY===REPOSITORY&&
  process.env.GITHUB_REF==='refs/heads/'+CONTROL_BRANCH&&
  ['push','workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME),'wrong_launcher_context');
}
async function launch(api,r){
 const app=validateApp((await api('GET','/api/v3/apps/'+APP)).data);
 emit({status:'CODEMAGIC_API_CONNECTED',appId:APP});
 if(r.existingBuildId)return {buildId:r.existingBuildId,operation:r.operation,requestId:r.requestId};
 const query=new URLSearchParams({app_id:APP,branch:BRANCH,workflow_id:WORKFLOWS[r.operation],
  label:r.requestId+'-'+r.operation,page_size:'100'});
 const previous=selectExisting(await api('GET','/api/v3/teams/'+app.team_id+'/builds?'+query),r.operation);
 if(previous){emit({status:'RESUMING_EXISTING_REQUEST',buildId:previous.id});
  return {buildId:previous.id,operation:r.operation,requestId:r.requestId};}
 const activeQuery=new URLSearchParams({app_id:APP,branch:BRANCH,workflow_id:WORKFLOWS[r.operation],status:'building',page_size:'100'});
 const active=await api('GET','/api/v3/teams/'+app.team_id+'/builds?'+activeQuery);
 check(Array.isArray(active.data)&&active.data.length===0&&!active.cursor,'another_delivery_workflow_is_active');
 verifyBranch();
 save('state',{status:'START_REQUEST_ATTEMPTED',operation:r.operation,requestId:r.requestId,reviewedCommit:COMMIT});
 const result=await api('POST','/api/v3/apps/'+APP+'/builds',startPayload(r.operation,r.requestId));
 check(HEX.test(result.data?.id),'api_launch_uncertain');
 const state={status:'BUILD_ACCEPTED',buildId:result.data.id,operation:r.operation,requestId:r.requestId,reviewedCommit:COMMIT};
 save('state',state);emit(state);
 if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,
  'Codemagic '+r.operation+': https://codemagic.io/app/'+APP+'/build/'+state.buildId+'\n');
 return state;
}
export async function poll(api,state,stopAtChallenge,{pause=wait,now=Date.now}={}){
 let challengeSeen=false,lastStatus,finalEvidence={},processed=new Set(),finalWaits=0;
 const end=now()+(stopAtChallenge?25:50)*60*1000;
 while(now()<end){
  let response;
  try{response=await api('GET','/api/v3/builds/'+state.buildId)}
  catch(error){if(error.message==='codemagic_http_404'){await pause(10000);continue}throw error}
  const build=validateBuild(response.data,state.operation,state.buildId);
  if(build.status!==lastStatus){emit({status:'CODEMAGIC_BUILD_STATUS',buildId:state.buildId,buildStatus:build.status});lastStatus=build.status}
  const actions=await api('GET','/api/v3/builds/'+state.buildId+'/actions?page_size=100');
  check(Array.isArray(actions.data)&&actions.total_pages<=1,'incomplete_action_inventory');
  for(const a of actions.data){
   if(a.type!=='script'||!a.finished_at||processed.has(a.id))continue;
   check(/^[A-Za-z0-9_-]+$/.test(a.id),'invalid_action_id');
   const log=(await api('GET','/api/v3/builds/'+state.buildId+'/actions/'+encodeURIComponent(a.id)+'/log?max_bytes=65536')).data;
   if(log?.state!=='available')continue;
   const evidence=extractEvidence(log.text);processed.add(a.id);
   for(const [name,value] of Object.entries(evidence)){save(name,value);finalEvidence[name]=value;emit({evidence:name,...value})}
   if(evidence.challenge){challengeSeen=true;emit({status:'PUBLIC_CHALLENGE_READY',buildId:state.buildId,commit:COMMIT});}
  }
  if(COMPLETE.has(build.status)){
   // The run can finish before the step's log has reached the log service.
   const verified=state.operation==='inspect'?!!finalEvidence.inspection:!!finalEvidence.delivery;
   if(build.status==='finished'&&!verified&&finalWaits++<18){await pause(10000);continue}
   const result={status:build.status==='finished'?'CODEMAGIC_RUN_FINISHED':'CODEMAGIC_RUN_STOPPED',
    buildId:state.buildId,operation:state.operation,buildStatus:build.status,reviewedCommit:COMMIT,
    evidence:Object.keys(finalEvidence),finishedAt:build.finished_at};
   save('result',result);emit(result);
   check(build.status==='finished','codemagic_build_'+build.status);
   check(state.operation==='inspect'?!!finalEvidence.inspection:!!finalEvidence.delivery,'missing_verified_result');
   output('waiting','false');return;
  }
  if(stopAtChallenge&&challengeSeen){output('waiting','true');return}
  await pause(10000);
 }
 throw Error('codemagic_monitor_timeout');
}
async function main(){
 const mode=process.argv[2];check(['--launch','--monitor'].includes(mode),'invalid_launcher_mode');validateRunner();
 const r=validateRequest(JSON.parse(readFileSync(REQUEST,'utf8')));
 if(r.operation==='offline'){emit({status:'OFFLINE_CONFIGURATION_ONLY',reviewedCommit:COMMIT});return}
 const api=createApi(process.env.CODEMAGIC_API_TOKEN);
 let state;
 if(mode==='--launch'){state=await launch(api,r);save('state',state);}
 else{
  check(existsSync(OUT+'/state.json'),'missing_accepted_build');
  state=JSON.parse(readFileSync(OUT+'/state.json'));
  check(HEX.test(state.buildId)&&state.operation===r.operation&&state.requestId===r.requestId,'invalid_resume_state');
 }
 await poll(api,state,mode==='--launch'&&r.operation==='deliver');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 main().catch(error=>{
  const reason=/^[a-z_]+(?:_\d{3})?$/.test(error.message)?error.message:'launcher_verification_failed';
  const result={status:'CODEMAGIC_AUTOMATION_STOPPED',reason,reviewedCommit:COMMIT};
  save('failure',result);emit(result);process.exitCode=1;
 });
}

