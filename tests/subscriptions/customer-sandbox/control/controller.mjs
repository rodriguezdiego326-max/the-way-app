import {execFileSync} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';

const source = '6a2ed183f2f2bcfd999c7c529c3a45764afe0fcf';
const branch = 'codex/subscription-checkout-pause';
const control = 'codex/customer-sandbox-356-control';
const app = '6a873baf8b77c8db0eea5054';
const team = '6a873b6283f29eaf6ae84119';
const workflow = 'solapath-customer-sandbox-sign-only';
const application = '/api/v3/apps/' + app;
const inventory = '/api/v3/teams/' + team + '/builds?' +
  new URLSearchParams({app_id:app,branch,workflow_id:workflow,page_size:'100'});
const idOK = id => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id);
const check = (ok,code) => { if(!ok) throw Error(code); };
const emit = row => console.log(JSON.stringify(row));

export async function selectBuild(api, head) {
  const owner = (await api(application)).data;
  check(owner?.id === app && owner.team_id === team && owner.archived === false, 'unexpected_app');
  const prior = await api(inventory);
  check(Array.isArray(prior.data) && prior.data.length <= 1 && !prior.cursor &&
    !(prior.total_pages > 1), 'ambiguous_inventory');
  if (prior.data.length) {
    const r = prior.data[0];
    check(idOK(r.id) && r.app_id === app && r.workflow?.id === workflow &&
      r.branch === branch && r.commit?.hash === source, 'existing_run_mismatch');
    return r.id;
  }
  check(head() === source, 'source_changed');
  if(api === liveAPI) emit({status:'SINGLE_SIGN_REQUEST',source});
  const launch = await api(application+'/builds','POST',{
    branch, workflow_id:workflow, inputs:{reviewed_commit:source},
    ssh_access_enabled:false, labels:['solapath-356-sign-only'],
  });
  check(idOK(launch.data?.id),'uncertain_launch');
  return launch.data.id;
}

async function liveAPI(path,method='GET',body) {
  const write = method === 'POST';
  check(write ? path === application+'/builds' : method === 'GET' && (path === application ||
    path === inventory || /^\/api\/v3\/builds\/[a-f0-9]{24}(?:\/actions\?page_size=100|\/actions\/[a-zA-Z0-9_-]+\/log\?max_bytes=65536)?$/.test(path)), 'unexpected_request');
  const token = process.env.CODEMAGIC_API_TOKEN;
  check(token && token.length>8 && !/[\r\n]/.test(token),'token_missing');
  for (let i=0;i<4;i++) {
    try {
      const res=await fetch('https://codemagic.io'+path,{method,redirect:'error',signal:AbortSignal.timeout(25000),
        headers:{'x-auth-token':token,'Content-Type':'application/json',Accept:'application/json'},
        body:write?JSON.stringify(body):undefined});
      check(res.ok,'codemagic_http_'+res.status);
      return await res.json();
    } catch (err) {
      if(write || i===3) throw err;
      await wait(3000);
    }
  }
}

export function audience(a) {
  check(a?.status==='CUSTOMER_SANDBOX_INVENTORY' && a.build===356 && a.distribution==='HOLD' &&
    [a.automaticGroups,a.automaticTesters,a.manualOwnerGroups].every(n=>Number.isSafeInteger(n)&&n>=0),
    'bad_audience');
  return {automaticGroups:a.automaticGroups,automaticTesters:a.automaticTesters,
    manualOwnerGroups:a.manualOwnerGroups,distribution:'HOLD'};
}

export function receipt(r) {
  check(r?.status==='CUSTOMER_SANDBOX_SIGNED' && r.source===source && r.build===356 &&
    r.bundle==='com.rfgforge.solapath' && r.internalOnly===true && r.appleUploads===0 &&
    r.physicalQualified===false && typeof r.ipaSha256==='string' && /^[a-f0-9]{64}$/.test(r.ipaSha256),
    'invalid_receipt');
  return {status:'SIGNED_INTERNAL_ONLY',build:356,source,ipaSha256:r.ipaSha256,
    appleUploads:0,physicalQualified:false,...audience(r.audience)};
}

const api = liveAPI;
async function proof(path) {
  const actions=await api(path+'/actions?page_size=100');
  check(Array.isArray(actions.data) && !(actions.total_pages>1),'incomplete_actions');
  let signed, seen;
  for(const a of actions.data.filter(x=>x.type==='script' && x.finished_at)){
    check(/^[a-zA-Z0-9_-]+$/.test(a.id),'action_id');
    const log=(await api(path+'/actions/'+a.id+'/log?max_bytes=65536')).data;
    if(log?.state!=='available') continue;
    for(const line of log.text.split('\n')){
      if(!line.startsWith('{')) continue;
      let r;
      try{r=JSON.parse(line);}catch{continue;}
      if(r?.status==='CUSTOMER_SANDBOX_INVENTORY') seen=audience(r);
      if(r?.status==='CUSTOMER_SANDBOX_SIGNED'){
        const next=receipt(r);
        check(!signed || JSON.stringify(signed)===JSON.stringify(next),'conflicting_proof');
        signed=next;
      }
    }
    for(const [tag,pattern] of [
      ['inventory_rejected',/Error: (inventory_http_\d+|wrong_apple_app|incomplete_inventory|build_number_in_use|unknown_distribution)/],
      ['export_guard',/invalid internal export|wrong identity or permissions|wrong profile|unexpected entitlement/],
      ['toolchain',/both SDKs at 27.2 are required/],
      ['compilation',/ARCHIVE FAILED|BUILD FAILED/],['export_failed',/EXPORT FAILED/],
      ['signature_check',/signing certificate|signature invalid/],['provisioning',/No profiles for|No signing certificate/],
    ]) if(pattern.test(log.text)) emit({stage:tag});
  }
  if(seen) emit({status:'APPLE_READBACK',...seen});
  if(signed && seen) check(Object.entries(seen).every(([k,v])=>signed[k]===v),'audience_changed');
  return signed;
}

async function main(){
  const env=process.env;
  check(env.GITHUB_REPOSITORY==='rodriguezdiego326-max/the-way-app' &&
    env.GITHUB_REF==='refs/heads/'+control && env.GITHUB_ACTOR==='rodriguezdiego326-max' &&
    env.GITHUB_RUN_ATTEMPT==='1' && env.GITHUB_EVENT_NAME==='push' &&
    env.PREVIOUS_HEAD===source && env.GITHUB_ACTIONS==='true','controller_scope');
  const id=await selectBuild(api,()=>execFileSync('git',['ls-remote','--exit-code','origin','refs/heads/'+branch],
    {encoding:'utf8',timeout:25000}).trim().split(/\s+/)[0]);
  emit({status:'MONITOR',id,source});
  const path='/api/v3/builds/'+id;
  const until=Date.now()+35*60*1000;
  while(Date.now()<until){
    const run=(await api(path)).data;
    check(run?.id===id && run.app_id===app && run.workflow?.id===workflow && !run.tag &&
      !run.pull_request && !run.remote_access_enabled && (!run.commit?.hash || run.commit.hash===source),'wrong_run');
    if(['finished','failed','timeout','skipped','canceled'].includes(run.status)){
      emit({status:run.status,id});
      check(run.commit?.hash===source && run.branch===branch,'source_unconfirmed');
      for(let attempt=0;attempt<3;attempt++){
        const signed=await proof(path);
        check(run.status==='finished','signing_failed');
        if(signed){emit(signed);return;}
        await wait(10000);
      }
      throw Error('receipt_unavailable');
    }
    await wait(15000);
  }
  throw Error('monitor_timeout');
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) main().catch(error=>{
  emit({status:'STOPPED',reason:/^[a-z_]+(?:_\d{3})?$/.test(error.message)?error.message:'request_failed'});
  process.exitCode=1;
});
