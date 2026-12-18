import {pathToFileURL} from 'node:url';
import {makeToken} from './staging-apple-api-auth.mjs';
const id='6803636196',type='subscriptionGracePeriods';
const app='/v1/apps/'+id, read=app+'/subscriptionGracePeriod', update='/v1/subscriptionGracePeriods/'+id;
const ensure=(ok,why)=>{if(!ok)throw Error(why)};
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function checkApp(result){
  const v=result?.data,a=v?.attributes;
  ensure(v?.id===id&&v.type==='apps'&&a?.bundleId==='com.rfgforge.solapath'&&a.name==='SOLAPATH'&&
    a.subscriptionStatusUrlVersionForSandbox==='V2'&&
    a.subscriptionStatusUrlForSandbox==='https://axlfbhiedcrefyffmfvs.supabase.co/functions/v1/apple-sandbox-lifecycle','app_mismatch');
}
function state(result){
  const v=result?.data,a=v?.attributes;
  ensure(v?.type===type&&v.id===id&&a&&typeof a.sandboxOptIn==='boolean','unexpected_grace');
  ensure(a.optIn===false,'production_not_off');
  ensure(['THREE_DAYS','SIXTEEN_DAYS','TWENTY_EIGHT_DAYS',null,undefined].includes(a.duration)&&
    ['ALL_RENEWALS','PAID_TO_PAID_ONLY',null,undefined].includes(a.renewalType),'unknown_settings');
  return {sandbox:a.sandboxOptIn,production:a.optIn,duration:a.duration??null,renewalType:a.renewalType??null};
}
export async function grace(api,pause=wait){
  checkApp(await api('GET',app));
  const prior=state(await api('GET',read));
  if(prior.sandbox)return {changed:false,...prior};
  const current=state(await api('GET',read));
  ensure(JSON.stringify(prior)===JSON.stringify(current),'configuration_drift');
  let failure;
  try{await api('PATCH',update,{data:{type,id,attributes:{sandboxOptIn:true}}})}catch(e){failure=e}
  // Never retry the mutation. Reconcile even if the transport failed.
  for(const delay of [0,2000,5000,10000]){
    if(delay)await pause(delay);
    const after=state(await api('GET',read));
    ensure(after.renewalType===prior.renewalType&&after.duration===prior.duration,'metadata_changed');
    if(after.sandbox)return {changed:true,...after};
  }
  throw failure??Error('not_confirmed');
}
async function main(){
  const env=process.env;
  ensure(env.CM_BRANCH==='codex/ios-sandbox-grace-362-api'&&/^[a-f0-9]{40}$/.test(env.CM_COMMIT)&&
    env.CM_COMMIT===env.GRACE_REVIEWED_COMMIT&&!env.CM_TAG&&!env.CM_PULL_REQUEST_NUMBER,'wrong_context');
  const token=makeToken(env);
  let writes=0;
  const api=async(method,path,body)=>{
    ensure((method==='GET'&&[app,read].includes(path)&&body===undefined)||
      (method==='PATCH'&&path===update&&++writes===1&&
      JSON.stringify(body)===JSON.stringify({data:{type,id,attributes:{sandboxOptIn:true}}})),'route_blocked');
    const res=await fetch('https://api.appstoreconnect.apple.com'+path,{method,redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
    if(!res.ok)throw Error('apple_'+method.toLowerCase()+'_http_'+res.status);
    return method==='GET'?res.json():null;
  };
  const result=await grace(api);
  console.log(JSON.stringify({status:'APPLE_SANDBOX_GRACE_VERIFIED',appId:id,sourceCommit:env.CM_COMMIT,...result}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{
  const reason=/^(?:apple_(?:get|patch)_http_\d{3}|app_mismatch|unexpected_grace|production_not_off|unknown_settings|configuration_drift|metadata_changed|wrong_context|route_blocked|not_confirmed)$/.test(e?.message)?e.message:'grace_check_stopped';
  console.log(JSON.stringify({status:'APPLE_SANDBOX_GRACE_STOPPED',reason}));process.exitCode=1;
});
