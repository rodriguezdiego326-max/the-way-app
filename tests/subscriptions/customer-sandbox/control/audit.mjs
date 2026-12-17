import { createHash } from 'node:crypto';
const source = '6a2ed183f2f2bcfd999c7c529c3a45764afe0fcf';
const build = '6b242cd431fc09bae70eead7';
const expected = 'b7dce6b383a8737e39f4bcaae8fa88666f7de18cb0b899d4f5525d58db0eeed1';
const app = '6a873baf8b77c8db0eea5054';
const workflow = 'solapath-customer-sandbox-sign-only';
const branch = 'codex/subscription-checkout-pause';
const path = '/api/v3/builds/' + build;
const list = '/api/v3/teams/6a873b6283f29eaf6ae84119/builds?' +
  new URLSearchParams({app_id:app,branch,workflow_id:workflow,page_size:'100'});
const check = (ok, why) => { if(!ok) throw Error(why); };
const emit = value => console.log(JSON.stringify(value));
async function read(route) {
  check(route===list || route===path || route===path+'/actions?page_size=100' ||
    (route.startsWith(path+'/actions/') && /^\/actions\/[a-zA-Z0-9_-]+\/log\?max_bytes=65536$/.test(route.slice(path.length))), 'route');
  const r = await fetch('https://codemagic.io'+route,{method:'GET',redirect:'error',
    headers:{'x-auth-token':process.env.CODEMAGIC_API_TOKEN},signal:AbortSignal.timeout(25000)});
  check(r.ok,'read_failed');
  return (await r.json()).data;
}
async function download(address) {
  // No API token, redirection credentials, URL logging or filesystem writes.
  for(let i=0;i<6;i++){
    const u=new URL(address);
    check(u.protocol==='https:' && !u.username && !u.password && !u.port &&
      /(^|\.)(codemagic\.io|googleapis\.com|amazonaws\.com|cloudfront\.net|googleusercontent\.com|cloudflarestorage\.com)$/.test(u.hostname),'download_origin');
    const r=await fetch(u,{method:'GET',redirect:'manual',credentials:'omit',signal:AbortSignal.timeout(60000)});
    if([301,302,303,307,308].includes(r.status)){
      check(r.headers.get('location'),'redirect_missing');
      address=new URL(r.headers.get('location'),u).href;
      continue;
    }
    check(r.status===200 && r.body,'download_failed');
    const hash=createHash('sha256');
    let size=0;
    for await(const block of r.body){
      size+=block.length;
      check(size<=300*1024*1024,'too_large');
      hash.update(block);
    }
    check(hash.digest('hex')===expected,'digest_mismatch');
    emit({status:'PRIVATE_IPA_MATCH',build:356,bytes:size,sha256:expected});
    return;
  }
  throw Error('redirect_limit');
}
async function main(){
  check(process.env.GITHUB_REPOSITORY==='rodriguezdiego326-max/the-way-app' &&
    process.env.GITHUB_REF==='refs/heads/codex/customer-sandbox-356-control' &&
    process.env.CODEMAGIC_API_TOKEN,'wrong_context');
  const rows=await read(list);
  check(rows.length===1 && rows[0].id===build,'inventory_changed');
  const run=await read(path);
  for(const r of [rows[0],run]) check(r.id===build && r.app_id===app && r.workflow?.id===workflow &&
    r.status==='finished' && r.branch===branch && r.commit?.hash===source,'run_changed');
  let matches=0,errors=0,verified=false,receipt=false,certificateInfo=0;
  for(const a of (await read(path+'/actions?page_size=100')).filter(a=>a.type==='script' && a.finished_at)){
    check(/^[a-zA-Z0-9_-]+$/.test(a.id),'bad_action');
    const log=await read(path+'/actions/'+a.id+'/log?max_bytes=65536');
    check(log?.state==='available','log_not_ready');
    for(const line of log.text.split('\n')){
      if(/signing certificate|signature invalid/.test(line)){
        matches++;
        if(/error:|failed|invalid|expired|missing|exception|absent|outside|wrong |not found/i.test(line)) errors++;
        if(/using|found|select|signing certificate:|code signing certificate|matching|with signing certificate/i.test(line)) certificateInfo++;
      }
      if(!line.startsWith('{'))continue;
      let item;
      try{item=JSON.parse(line);}catch{continue;}
      if(item?.platform==='iPhoneOS' && item.signed===true && item.build==='356' &&
        item.sdk==='iphoneos27.2' && item.bundle==='com.rfgforge.solapath' && item.resources===8) verified=true;
      if(item?.status==='CUSTOMER_SANDBOX_SIGNED' && item.source===source && item.build===356 &&
        item.ipaSha256===expected && item.internalOnly===true && item.appleUploads===0 &&
        item.audience?.automaticTesters===2 && item.audience.distribution==='HOLD') receipt=true;
    }
  }
  emit({status:'SIGNATURE_REVIEW',matches,certificateInfo,errors,verified,receipt});
  const files=[...(run.artifacts??[]),...(rows[0].artifacts??[])];
  const ipa=files.find(f=>f.type==='ipa' && f.short_lived_download_url);
  emit({status:'PRIVATE_ARTIFACT',listed:!!ipa,artifactCount:run.artifacts?.length??rows[0].artifacts?.length??0});
  check(ipa,'missing_ipa');
  await download(ipa.short_lived_download_url);
  check(receipt && verified && errors===0,'check_signature');
}
main().catch(err=>{
  emit({status:'STOPPED',reason:/^[a-z_]+$/.test(err.message)?err.message:'readback_error'});
  process.exitCode=1;
});
