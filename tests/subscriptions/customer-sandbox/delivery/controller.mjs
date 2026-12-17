import {download,digest} from './upload.mjs';
import {execFileSync} from 'node:child_process';
import {setTimeout as wait} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';

const source = '505ce2d1bf85397f5e771bf7ae4830c11e78ad66';
const branch = 'codex/customer-356-owner-upload';
const control = 'codex/customer-356-owner-upload-control';
const app = '6a873baf8b77c8db0eea5054';
const team = '6a873b6283f29eaf6ae84119';
const workflow = 'solapath-356-owner-upload';
const application = '/api/v3/apps/' + app;
const inventory = '/api/v3/teams/' + team + '/builds?' +
  new URLSearchParams({app_id:app,branch,workflow_id:workflow,page_size:'100'});
const idOK = id => typeof id === 'string' && /^[a-f0-9]{24}$/.test(id);
const check = (ok,code) => { if(!ok) throw Error(code); };
const emit = row => console.log(JSON.stringify(row));

const original='/api/v3/builds/6b242cd431fc09bae70eead7';
const signedSource='6a2ed183f2f2bcfd999c7c529c3a45764afe0fcf';
const signedList='/api/v3/teams/'+team+'/builds?'+new URLSearchParams({
  app_id:app,branch:'codex/subscription-checkout-pause',workflow_id:'solapath-customer-sandbox-sign-only',page_size:'100'});
async function privateArtifact(api){
  const rows=(await api(signedList)).data;
  const detail=(await api(original)).data;
  check(rows?.length===1,'ambiguous_archive');
  for(const r of [detail,rows[0]])check(r?.id==='6b242cd431fc09bae70eead7' && r.status==='finished' &&
    r.app_id===app && r.branch==='codex/subscription-checkout-pause' && r.commit?.hash===signedSource &&
    r.workflow?.id==='solapath-customer-sandbox-sign-only','wrong_archive');
  for(const r of [detail,rows[0]]){
    const files=(r.artifacts??[]).filter(a=>a.type==='ipa');
    check(files.length<=1,'multiple_packages');
    if(files[0]?.short_lived_download_url)return files[0].short_lived_download_url;
  }
  throw Error('archive_missing');
}
async function transferForSameApp(api){
  const verified=await download(await privateArtifact(api));
  check(verified.length===13022835,'wrong_archive_length');
  emit({status:'SIGNED_IPA_RECHECKED',ipaSha256:digest,bytes:verified.length});
  const fresh=await privateArtifact(api);
  check(new URL(fresh).protocol==='https:','wrong_transfer');
  const encoded=Buffer.from(fresh).toString('base64url');
  // Mask both forms before the same private project receives its temporary URL.
  console.log('::add-mask::'+fresh);
  console.log('::add-mask::'+encoded);
  return encoded;
}
export async function selectBuild(api, head, provide=transferForSameApp) {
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
  const transfer=await provide(api);
  check(typeof transfer==='string' && transfer.length>0 && head()===source,'source_or_transfer_changed');
  if(api === liveAPI) emit({status:'SINGLE_UPLOAD_JOB_REQUEST',source});
  const launch = await api(application+'/builds','POST',{
    branch, workflow_id:workflow, inputs:{reviewed_commit:source},environment:{variables:{PRIVATE_356_DOWNLOAD:transfer}},
    ssh_access_enabled:false, labels:['solapath-356-owner-upload'],
  });
  check(idOK(launch.data?.id),'uncertain_launch');
  return launch.data.id;
}

async function liveAPI(path,method='GET',body) {
  const write = method === 'POST';
  check(write ? path === application+'/builds' : method === 'GET' && (path === application ||
    path === inventory || path===signedList || path===original || /^\/api\/v3\/builds\/[a-f0-9]{24}(?:\/actions\?page_size=100|\/actions\/[a-zA-Z0-9_-]+\/log\?max_bytes=65536)?$/.test(path)), 'unexpected_request');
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
export function receipt(r) {
  check(r?.status==='OWNER_TESTFLIGHT_VERIFIED' && r.build===356 && r.source===source &&
    r.ipaSha256===digest && r.processing==='VALID' && r.beta==='IN_BETA_TESTING' &&
    r.internalOnly===true && r.automaticTesters===1 && r.individualTesters===0 &&
    r.manualAssignments===0 && r.attempts===1 && r.physicalQualified===false,'invalid_receipt');
  return {status:'OWNER_TESTFLIGHT_VERIFIED',source,build:356,ipaSha256:digest,processing:'VALID',
    beta:'IN_BETA_TESTING',internalOnly:true,automaticTesters:1,individualTesters:0,manualAssignments:0,
    attempts:1,physicalQualified:false};
}
async function proof(path) {
  const actions=await api(path+'/actions?page_size=100');
  check(Array.isArray(actions.data) && !(actions.total_pages>1),'incomplete_actions');
  let result;
  for(const a of actions.data.filter(x=>x.type==='script' && x.finished_at)){
    check(/^[a-zA-Z0-9_-]+$/.test(a.id),'action_id');
    const log=(await api(path+'/actions/'+a.id+'/log?max_bytes=65536')).data;
    if(log?.state!=='available')continue;
    for(const line of log.text.split('\n')){
      if(!line.startsWith('{'))continue;
      let r;
      try{r=JSON.parse(line);}catch{continue;}
      if(r?.status==='OWNER_TESTFLIGHT_VERIFIED'){
        check(!result,'duplicate_receipt');
        result=receipt(r);
      }
      if(r?.source!==source || r.build!==356)continue;
      if(['OWNER_UPLOAD_START','OWNER_UPLOAD_UNCERTAIN','OWNER_UPLOAD_ACCEPTED'].includes(r.status))
        emit({status:r.status});
      if(r.status==='OWNER_PROCESSING' && ['NOT_LISTED','PROCESSING','WAITING_FOR_READBACK','WAITING_FOR_TESTFLIGHT'].includes(r.state))
        emit({status:r.status,state:r.state});
      if(r.status==='OWNER_DELIVERY_STOPPED' && ['context','private_download','signature','audience','upload','readback'].includes(r.phase)
        && /^[a-z_0-9]{1,55}$/.test(r.reason))emit({status:r.status,phase:r.phase,reason:r.reason});
    }
  }
  return result;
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
