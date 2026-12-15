import {validateDelivery} from './integrated-physical-receipts.mjs';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
export const APP='6a873baf8b77c8db0eea5054', REPO='rodriguezdiego326-max/the-way-app',
 BRANCH='codex/a17-integrated-physical-sign', CONTROL='codex/a17-integrated-physical-sign-control-receipt-retry',
 COMMIT='5b314dde65f277bdfa36e5d27202afee06f1bc7c', WORKFLOW='solapath-a17-integrated-physical-sign',
 LABEL='a17-integrated-physical-sign-receipt-retry-20261215', TARGET='org.solapath.fixture.audioprotection';
export const FAILED_RUNS=Object.freeze({
 '6b21580350f74aa3957775df':'3a2b3f008c67b45ca55e6ef9bcec1f6e9e6a9175',
 '6b21633d50f74aa395777bb2':'d621cfa5c7c450582e58898ab806230e92ebca45',
});
const failedIds=Object.keys(FAILED_RUNS);
const HEX=/^[0-9a-f]{24}$/, TERMINAL=new Set(['finished','failed','canceled','timeout','skipped']);
const check=(ok,m)=>{if(!ok)throw Error(m)};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const emit=o=>console.log(JSON.stringify(o));
const save=(name,value)=>{mkdirSync('out/integrated-physical-sign-controller',{recursive:true});writeFileSync('out/integrated-physical-sign-controller/'+name+'.json',JSON.stringify(value,null,2)+'\n');emit(value)};
export const payload=()=>({workflow_id:WORKFLOW,branch:BRANCH,inputs:{reviewed_commit:COMMIT},labels:[LABEL],ssh_access_enabled:false});
export function apiFor(token,fetcher=fetch){
 check(typeof token==='string'&&token.length>8&&!/[\r\n]/.test(token),'missing_token');
 return async(method,path,body)=>{
  const getAllowed=path==='/api/v3/apps/'+APP||path==='/api/v3/teams/6a873b6283f29eaf6ae84119/builds?'+new URLSearchParams({app_id:APP,branch:BRANCH,workflow_id:WORKFLOW,page_size:'100'})||/^\/api\/v3\/builds\/[0-9a-f]{24}(?:\/actions\?page_size=100|\/actions\/[A-Za-z0-9_-]+\/log\?max_bytes=65536)?$/.test(path);
  check((method==='GET'&&getAllowed&&body===undefined)||method==='POST','wrong_api_path');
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
export function validBuild(b,id,expectedCommit=COMMIT){
 check(HEX.test(id)&&b?.id===id&&b.app_id===APP&&b.workflow?.id===WORKFLOW&&b.workflow?.source==='file'&&!b.tag&&!b.pull_request&&!b.remote_access_enabled,'wrong_build');
 if(b.branch!=null)check(b.branch===BRANCH,'wrong_branch');
 if(b.commit?.hash!=null)check(b.commit.hash===expectedCommit,'wrong_commit');
 if(TERMINAL.has(b.status))check(b.branch===BRANCH&&b.commit?.hash===expectedCommit,'unverified_terminal');
 return b;
}
export function verifyFailed(build,id){
 check(Object.hasOwn(FAILED_RUNS,id),'previous_unknown');
 validBuild(build,id,FAILED_RUNS[id]);
 check(build.status==='failed','previous_not_failed');
 return build;
}
export function existing(inventory){
 check(Array.isArray(inventory.data)&&!inventory.cursor&&inventory.data.length>=failedIds.length&&inventory.data.length<=failedIds.length+1,'ambiguous_inventory');
 for(const id of failedIds){
  const matches=inventory.data.filter(build=>build.id===id);
  check(matches.length===1,'previous_missing_or_duplicate');
  verifyFailed(matches[0],id);
 }
 const next=inventory.data.find(build=>!Object.hasOwn(FAILED_RUNS,build.id));
 return next?validBuild(next,next.id):null;
}
export function validateReceipts(s,d){return validateDelivery(s,d,COMMIT)}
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
 check(process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_REPOSITORY===REPO&&process.env.GITHUB_REF==='refs/heads/'+CONTROL&&process.env.GITHUB_EVENT_NAME==='push'&&process.env.GITHUB_RUN_ATTEMPT==='1','wrong_runner');
 const api=apiFor(process.env.CODEMAGIC_API_TOKEN);
 const app=validApp((await api('GET','/api/v3/apps/'+APP)).data);
 const query=new URLSearchParams({app_id:APP,branch:BRANCH,workflow_id:WORKFLOW,page_size:'100'});
 const root='/api/v3/teams/'+app.team_id+'/builds?';
 for(const id of failedIds){
  verifyFailed((await api('GET','/api/v3/builds/'+id)).data,id);
  emit({status:'EXACT_PREVIOUS_FAILED_BUILD_CONFIRMED',buildId:id,sourceCommit:FAILED_RUNS[id]});
 }
 const prior=existing(await api('GET',root+query));
 let id;
 if(prior){id=prior.id;emit({status:'RESUMING_ONLY_EXISTING_SIGNING',buildId:id})}
 else{
  const ref=execFileSync('git',['ls-remote','--exit-code','origin','refs/heads/'+BRANCH],{encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']}).trim().split(/\s/)[0];
  check(ref===COMMIT,'branch_changed');
  save('state',{status:'FIXTURE_SIGN_REPLACEMENT_LAUNCH_ATTEMPTED',sourceCommit:COMMIT,previousFailedBuildIds:failedIds});
  const r=await api('POST','/api/v3/apps/'+APP+'/builds',payload());
  id=r.data?.id;check(HEX.test(id),'launch_uncertain');
  check(!Object.hasOwn(FAILED_RUNS,id),'previous_build_reused');
  save('state',{status:'BUILD_ACCEPTED',buildId:id,sourceCommit:COMMIT,previousFailedBuildIds:failedIds});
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
