import {execFileSync} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';

const source = '136ccb7579a732cab77e0d17426757354d256348';
const branch = 'codex/customer-361-owner-recovery';
const control = 'codex/customer-361-owner-recovery-control';
const app = '6a873baf8b77c8db0eea5054';
const team = '6a873b6283f29eaf6ae84119';
const workflow = 'solapath-361-owner-recovery';
const application = '/api/v3/apps/' + app;
const inventory = '/api/v3/teams/' + team + '/builds?' +
  new URLSearchParams({app_id:app,branch,workflow_id:workflow,page_size:'100'});
const idOK = id => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id);
const check = (ok,code) => { if(!ok) throw Error(code); };
const emit = row => console.log(JSON.stringify(row));

export async function selectBuild(api, head) {
  const previous=(await api('/api/v3/builds/6b24915531fc09bae70f12dd')).data;
  check(previous?.id==='6b24915531fc09bae70f12dd' && previous.app_id===app && previous.status==='failed' &&
    previous.branch==='codex/customer-361-owner-upload' && previous.commit?.hash==='819db70abc69caf6b0e3a4159e92488773294cd6' &&
    previous.workflow?.id==='solapath-361-owner-upload','prior_run_unconfirmed');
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
  if(api === liveAPI) emit({status:'SINGLE_UPLOAD_JOB_REQUEST',source});
  const launch = await api(application+'/builds','POST',{
    branch, workflow_id:workflow, inputs:{reviewed_commit:source},
    ssh_access_enabled:false, labels:['solapath-361-owner-recovery'],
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

const api=liveAPI;
export function receipt(r,signed) {
  check(signed?.status==='CUSTOMER_SANDBOX_SIGNED' && signed.build===361 && signed.source===source &&
    signed.bundle==='com.rfgforge.solapath' && signed.internalOnly===true && signed.appleUploads===0 &&
    signed.physicalQualified===false && /^[a-f0-9]{64}$/.test(signed.ipaSha256),'invalid_archive');
  const digest=signed.ipaSha256;
  check(r?.status==='OWNER_TESTFLIGHT_VERIFIED' && r.build===361 && r.source===source &&
    r.ipaSha256===digest && r.processing==='VALID' && r.beta==='IN_BETA_TESTING' &&
    r.internalOnly===true && r.automaticTesters===1 && r.individualTesters===0 &&
    r.manualAssignments===0 && r.attempts===1 && r.physicalQualified===false,'invalid_receipt');
  return {status:'OWNER_TESTFLIGHT_VERIFIED',source,build:361,ipaSha256:digest,processing:'VALID',
    beta:'IN_BETA_TESTING',internalOnly:true,automaticTesters:1,individualTesters:0,manualAssignments:0,
    attempts:1,physicalQualified:false};
}
async function proof(path) {
  const actions=await api(path+'/actions?page_size=100');
  check(Array.isArray(actions.data) && !(actions.total_pages>1),'incomplete_actions');
  let result,signed;
  for(const a of actions.data.filter(x=>x.type==='script' && x.finished_at)){
    check(/^[a-zA-Z0-9_-]+$/.test(a.id),'action_id');
    const log=(await api(path+'/actions/'+a.id+'/log?max_bytes=65536')).data;
    if(log?.state!=='available')continue;
    for(const line of log.text.split('\n')){
      if(!line.startsWith('{'))continue;
      let r;
      try{r=JSON.parse(line);}catch{continue;}
      if(r?.status==='CUSTOMER_SANDBOX_SIGNED'){
        check(!signed,'duplicate_signing_record');
        signed=r;
      }
      if(r?.status==='OWNER_TESTFLIGHT_VERIFIED'){
        check(!result,'duplicate_receipt');
        result=r;
      }
      if(r?.source!==source || r.build!==361)continue;
      if(r.status==='PRIOR_OWNER_SCOPE_CONFIRMED' && r.priorBuilds?.join(',')==='356,357,358,359,360')
        emit({status:r.status,priorBuilds:[356,357,358,359,360]});
      if(['OWNER_UPLOAD_START','OWNER_UPLOAD_UNCERTAIN','OWNER_UPLOAD_ACCEPTED'].includes(r.status))
        emit({status:r.status});
      if(r.status==='OWNER_PROCESSING' && ['NOT_LISTED','UPLOAD_VISIBLE','PROCESSING','WAITING_FOR_READBACK','WAITING_FOR_TESTFLIGHT'].includes(r.state))
        emit({status:r.status,state:r.state});
      if(r.status==='OWNER_DELIVERY_STOPPED' && ['context','signature','audience','upload','readback'].includes(r.phase)
        && /^[a-z_0-9]{1,55}$/.test(r.reason))emit({status:r.status,phase:r.phase,reason:r.reason});
    }
  }
  return result ? receipt(result,signed) : undefined;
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
  const until=Date.now()+40*60*1000;
  while(Date.now()<until){
    const run=(await api(path)).data;
    check(run?.id===id && run.app_id===app && run.workflow?.id===workflow && !run.tag &&
      !run.pull_request && !run.remote_access_enabled && (!run.commit?.hash || run.commit.hash===source),'wrong_run');
    if(['finished','failed','timeout','skipped','canceled'].includes(run.status)){
      emit({status:run.status,id});
      check(run.commit?.hash===source && run.branch===branch,'source_unconfirmed');
      for(let attempt=0;attempt<3;attempt++){
        const verified=await proof(path);
        check(run.status==='finished','delivery_failed');
        if(verified){emit(verified);return;}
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
