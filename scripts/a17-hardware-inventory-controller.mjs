import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
export const APP='6a873baf8b77c8db0eea5054', REPO='rodriguezdiego326-max/the-way-app',
 BRANCH='codex/a17-hardware-fixture-inventory', CONTROL='codex/a17-hardware-fixture-inventory-control',
 COMMIT='289d03535f878b743f94b461c254b19c5b1c9893', WORKFLOW='solapath-a17-hardware-fixture-inventory',
 LABEL='a17-fixture-registration-20261214', TARGET='org.solapath.fixture.audioprotection';
const HEX=/^[0-9a-f]{24}$/, TERMINAL=new Set(['finished','failed','canceled','timeout','skipped']);
const check=(ok,m)=>{if(!ok)throw Error(m)};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const emit=o=>console.log(JSON.stringify(o));
const save=(name,value)=>{mkdirSync('out/fixture-inventory',{recursive:true});writeFileSync('out/fixture-inventory/'+name+'.json',JSON.stringify(value,null,2)+'\n');emit(value)};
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
 check(a?.id===APP&&HEX.test(a.team_id)&&a.archived===false&&['https://github.com/'+REPO,'https://github.com/'+REPO+'.git','git@github.com:'+REPO+'.git'].includes(a.repository?.url),'wrong_app');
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
export function extract(log){
 const rows=[];
 for(const line of String(log??'').split('\n')){
   if(!line.startsWith('{'))continue;
   let r;try{r=JSON.parse(line)}catch{continue}
   if(r.status!=='FIXTURE_REGISTRATION_READ_ONLY')continue;
   check(Object.keys(r).sort().join(',')==='appRecord,appleMutations,appleUploads,bundleId,bundleRecord,sourceCommit,status'&&
   r.sourceCommit===COMMIT&&r.bundleId===TARGET&&['MATCH','NO_VISIBLE_RECORD'].includes(r.bundleRecord)&&['MATCH','NO_VISIBLE_RECORD'].includes(r.appRecord)&&r.appleMutations===0&&r.appleUploads===0,'invalid_receipt');
   rows.push(r);
 }
 check(rows.length<=1,'ambiguous_receipt');
 return rows[0];
}
async function run(){
 check(process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_REPOSITORY===REPO&&process.env.GITHUB_REF==='refs/heads/'+CONTROL&&process.env.GITHUB_EVENT_NAME==='push','wrong_runner');
 const api=apiFor(process.env.CODEMAGIC_API_TOKEN);
 const app=validApp((await api('GET','/api/v3/apps/'+APP)).data);
 const query=new URLSearchParams({app_id:APP,branch:BRANCH,workflow_id:WORKFLOW,page_size:'100'});
 const root='/api/v3/teams/'+app.team_id+'/builds?';
 const prior=existing(await api('GET',root+query));
 let id;
 if(prior){id=prior.id;emit({status:'RESUMING_ONLY_EXISTING_INVENTORY',buildId:id})}
 else{
  const ref=execFileSync('git',['ls-remote','--exit-code','origin','refs/heads/'+BRANCH],{encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']}).trim().split(/\s/)[0];
  check(ref===COMMIT,'branch_changed');
  save('state',{status:'INVENTORY_LAUNCH_ATTEMPTED',sourceCommit:COMMIT});
  const r=await api('POST','/api/v3/apps/'+APP+'/builds',payload());
  id=r.data?.id;check(HEX.test(id),'launch_uncertain');
  save('state',{status:'BUILD_ACCEPTED',buildId:id,sourceCommit:COMMIT});
 }
 let last,done=0;const end=Date.now()+22*60000;
 while(Date.now()<end){
  const b=validBuild((await api('GET','/api/v3/builds/'+id)).data,id);
  if(b.status!==last){emit({status:'INVENTORY_BUILD_STATUS',buildId:id,buildStatus:b.status});last=b.status}
  if(TERMINAL.has(b.status)){
   check(b.status==='finished','inventory_build_'+b.status);
   const actions=await api('GET','/api/v3/builds/'+id+'/actions?page_size=100');
   check(Array.isArray(actions.data)&&actions.total_pages<=1,'incomplete_actions');
   const receipts=[];
   for(const a of actions.data.filter(a=>a.type==='script'&&a.finished_at)){
    check(/^[A-Za-z0-9_-]+$/.test(a.id),'invalid_action');
    const l=(await api('GET','/api/v3/builds/'+id+'/actions/'+encodeURIComponent(a.id)+'/log?max_bytes=65536')).data;
    if(l?.state==='available'){const x=extract(l.text);if(x)receipts.push(x)}
   }
   check(receipts.length<=1,'ambiguous_receipt');
   if(receipts.length===1){save('verified',{...receipts[0],buildId:id,buildStatus:b.status});return}
   if(++done>12)throw Error('missing_verified_receipt');
  }
  await wait(10000);
 }
 throw Error('monitor_timeout_preserve_existing_run');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)run().catch(e=>{const s=/^[a-z_]+(?:_\d{3})?$/.test(e.message)?e.message:'inventory_stopped';save('failure',{status:'FIXTURE_INVENTORY_STOPPED',reason:s,sourceCommit:COMMIT});process.exitCode=1});
