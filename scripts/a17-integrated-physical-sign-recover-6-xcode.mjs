import {APP,REPO,COMMIT,validApp,validBuild,extract,distinct,validateReceipts} from './a17-integrated-physical-sign-xcode-retry-controller.mjs';
import {mkdirSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

export const BUILD='6b21633d50f74aa395777bb2';
export const RECOVERY_BRANCH='codex/a17-integrated-physical-sign-recover-6-xcode';
const root='/api/v3/builds/'+BUILD;
const app='/api/v3/apps/'+APP;
const action=/^[A-Za-z0-9_-]+$/;
const terminal=new Set(['finished','failed','canceled','timeout','skipped']);
const requireTrue=(ok,code)=>{if(!ok)throw Error(code)};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
export function getOnly(token,fetcher=fetch){
 requireTrue(typeof token==='string'&&token.length>8&&!/[\r\n]/.test(token),'missing_token');
 return async path=>{
  const allowed=path===app||path===root||path===root+'/actions?page_size=100'||
    (path.startsWith(root+'/actions/')&&path.endsWith('/log?max_bytes=65536')&&action.test(path.slice((root+'/actions/').length,-('/log?max_bytes=65536').length)));
  requireTrue(allowed,'wrong_recovery_path');
  let response;try{response=await fetcher('https://codemagic.io'+path,{method:'GET',redirect:'error',signal:AbortSignal.timeout(30000),headers:{'x-auth-token':token}})}catch{throw Error('recovery_transport_failed')}
  requireTrue(response.ok,'recovery_http_'+response.status);
  let raw;try{raw=await response.text()}catch{throw Error('recovery_read_failed')}
  requireTrue(Buffer.byteLength(raw)<4*1024*1024,'recovery_response_too_large');
  try{return JSON.parse(raw)}catch{throw Error('recovery_invalid_json')}
 };
}
export async function verifyExactRun(get){
 validApp((await get(app)).data);
 const b=validBuild((await get(root)).data,BUILD);
 const state={sourceCommit:COMMIT,codemagicBuildId:BUILD,buildStatus:b.status};
 if(!terminal.has(b.status))return {status:'RECOVERY_ACTIVE',...state};
 if(b.status!=='finished')return {status:'RECOVERY_TERMINAL_STOPPED',...state,readOnlyAppleInventoryRequiredBeforeRetry:true};
 const a=await get(root+'/actions?page_size=100');
 requireTrue(Array.isArray(a.data)&&a.total_pages===1&&!a.cursor,'recovery_incomplete_actions');
 const rows=[];
 for(const item of a.data.filter(x=>x.type==='script'&&x.finished_at)){
  requireTrue(typeof item.id==='string'&&action.test(item.id),'recovery_invalid_action');
  const l=(await get(root+'/actions/'+item.id+'/log?max_bytes=65536')).data;
  if(l?.state==='available')rows.push(...extract(l.text));
 }
 const signed=distinct(rows.filter(x=>x.signedInternalOnly===true)),delivery=distinct(rows.filter(x=>x.status==='FIXTURE_OWNER_ONLY_TESTFLIGHT_DELIVERED'));
 requireTrue(signed.length<=1&&delivery.length<=1,'recovery_ambiguous_receipts');
 if(signed.length!==1||delivery.length!==1)return {status:'RECOVERY_RECEIPTS_PENDING',...state};
 return {...validateReceipts(signed[0],delivery[0]),codemagicBuildId:BUILD,buildStatus:'finished'};
}
const emit=(value)=>console.log(JSON.stringify(value));
const save=(name,value)=>{mkdirSync('out/integrated-physical-sign-recovery',{recursive:true});writeFileSync('out/integrated-physical-sign-recovery/'+name+'.json',JSON.stringify(value,null,2)+'\n');emit(value)};
async function main(){
 requireTrue(process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_REPOSITORY===REPO&&process.env.GITHUB_REF==='refs/heads/'+RECOVERY_BRANCH&&process.env.GITHUB_EVENT_NAME==='push'&&process.env.GITHUB_RUN_ATTEMPT==='1','wrong_recovery_runner');
 const get=getOnly(process.env.CODEMAGIC_API_TOKEN);
 let previous='',pending=0;
 const end=Date.now()+62*60000;
 while(Date.now()<end){
  const r=await verifyExactRun(get);
  if(r.signed&&r.delivery){save('verified',r);return}
  const key=r.status+':'+r.buildStatus;
  if(key!==previous){save('state',r);previous=key}
  if(r.status==='RECOVERY_TERMINAL_STOPPED')throw Error('recovery_terminal_stopped');
  if(r.status==='RECOVERY_RECEIPTS_PENDING'&&++pending>12)throw Error('recovery_missing_receipts');
  await wait(10000);
 }
 throw Error('recovery_monitor_timeout');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{
 const reason=/^[a-z_]+(?:_\d{3})?$/.test(e.message)?e.message:'recovery_stopped';
 save('failure',{status:'RECOVERY_STOPPED',reason,sourceCommit:COMMIT,codemagicBuildId:BUILD});process.exitCode=1
});
