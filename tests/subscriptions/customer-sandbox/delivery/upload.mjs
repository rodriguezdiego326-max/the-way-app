import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readdirSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {makeToken} from '../../../../scripts/staging-apple-api-auth.mjs';
import {verifyApple,verifyOwnerOnly} from './apple.mjs';

export const digest='b7dce6b383a8737e39f4bcaae8fa88666f7de18cb0b899d4f5525d58db0eeed1';
const check=(ok,reason)=>{if(!ok)throw Error(reason);};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const report=(status,fields={})=>console.log(JSON.stringify({status,source:process.env.CM_COMMIT,build:356,...fields}));
let phase='context';

export async function download(address,request=fetch){
  for(let i=0;i<6;i++){
    const u=new URL(address);
    check(u.protocol==='https:' && !u.username && !u.password && !u.port &&
      /(^|\.)(codemagic\.io|googleapis\.com|amazonaws\.com|cloudfront\.net|googleusercontent\.com|cloudflarestorage\.com)$/.test(u.hostname),'download_origin');
    const r=await request(u,{method:'GET',redirect:'manual',credentials:'omit',signal:AbortSignal.timeout(60000)});
    if([301,302,303,307,308].includes(r.status)){
      check(r.headers.get('location'),'redirect_missing');
      address=new URL(r.headers.get('location'),u).href;
      continue;
    }
    check(r.status===200 && r.body,'download_failed');
    const blocks=[];
    let size=0;
    for await(const block of r.body){
      size+=block.length;
      check(size<=13022835,'oversize');
      blocks.push(block);
    }
    const bytes=Buffer.concat(blocks);
    check(size===13022835 && sha(bytes)===digest,'ipa_mismatch');
    return bytes;
  }
  throw Error('redirect_limit');
}

async function read(method,path){
  check(method==='GET' && path.startsWith('/v1/'),'read_only');
  for(let i=0;i<3;i++){
    let r;
    try{
      r=await fetch('https://api.appstoreconnect.apple.com'+path,{method,redirect:'error',
        signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+makeToken(process.env)}});
      if(r.ok)return await r.json();
    }catch{}
    if(i===2 || (r && r.status<500 && r.status!==429))throw Error('apple_http_'+(r?.status??0));
    await wait(1200);
  }
}

export async function submitOnce(beforeCheck,upload,readback,emit){
  const before=await beforeCheck();
  check(before.automaticTesters===1 && before.manualTesters===1 && before.activeBuilds>0 &&
    before.status==='OWNER_ONLY_READBACK','wrong_audience');
  const started=Date.now();
  emit('OWNER_UPLOAD_START',{activeBuilds:before.activeBuilds,ipaSha256:digest});
  let accepted=false;
  try{upload();accepted=true;}catch{}
  emit(accepted?'OWNER_UPLOAD_ACCEPTED':'OWNER_UPLOAD_UNCERTAIN',{attempts:1});
  // From this point on, only read from Apple, even on an ambiguous transport failure.
  return readback(before,started);
}

async function monitor(before,started){
  phase='readback';
  const deadline=started+16*60000;
  let last='';
  do{
    let state;
    try{state=await verifyApple(read,before,started);}
    catch(e){
      if(!/^apple_http_(404|429|0|5\d\d)$/.test(e.message))throw e;
      state='WAITING_FOR_READBACK';
    }
    if(state==='OWNER_AVAILABLE'){
      report('OWNER_TESTFLIGHT_VERIFIED',{ipaSha256:digest,processing:'VALID',beta:'IN_BETA_TESTING',
        internalOnly:true,automaticTesters:1,individualTesters:0,manualAssignments:0,attempts:1,physicalQualified:false});
      return;
    }
    if(last!==state){report('OWNER_PROCESSING',{state});last=state;}
    await wait(15000);
  }while(Date.now()<deadline);
  throw Error('processing_pending');
}

async function main(){
  const e=process.env;
  check(e.CM_BRANCH==='codex/customer-356-owner-upload' && e.REVIEWED_COMMIT===e.CM_COMMIT &&
    e.CM_COMMIT===execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim() &&
    !e.CM_TAG && !e.CM_PULL_REQUEST_NUMBER && !e.GITHUB_ACTIONS,'wrong_context');
  phase='private_download';
  const ticket=e.PRIVATE_356_DOWNLOAD;
  delete e.PRIVATE_356_DOWNLOAD;
  check(ticket && /^[A-Za-z0-9_-]+$/.test(ticket),'missing_transfer');
  const work=mkdtempSync(join(tmpdir(),'owner356-'));
  try{
    const ipa=join(work,'SOLAPATH-Sandbox-356.ipa');
    writeFileSync(ipa,await download(Buffer.from(ticket,'base64url').toString('utf8')),{mode:0o600,flag:'wx'});
    phase='signature';
    const run=(cmd,args)=>execFileSync(cmd,args,{stdio:'pipe',timeout:60000});
    run('unzip',['-q',ipa,'-d',work]);
    const apps=readdirSync(join(work,'Payload')).filter(name=>name.endsWith('.app'));
    check(apps.length===1,'unexpected_apps');
    const app=join(work,'Payload',apps[0]);
    run('codesign',['--verify','--deep','--strict',app]);
    const info=JSON.parse(run('python3',['-c',`import sys,json,plistlib
with open(sys.argv[1],'rb') as f: info=plistlib.load(f)
print(json.dumps({k:v for k,v in info.items() if k.startswith(('CFBundleIdentifier','CFBundleVersion','CFBundleShortVersionString','Solapath','DTSDKName'))}))`,join(app,'Info.plist')]));
    check(info.CFBundleIdentifier==='com.rfgforge.solapath' && info.CFBundleVersion==='356' &&
      info.CFBundleShortVersionString==='0.3.1' && info.SolapathCustomerSandboxOnly===true &&
      info.DTSDKName==='iphoneos27.2' && !info.SolapathProductionCheckout &&
      !info.SolapathInternalCheckoutDiagnostic && !info.SolapathStagingFamilySandboxCheckout,'identity');
    phase='audience';
    await submitOnce(async()=>{
      const before=await verifyOwnerOnly(read);
      check(sha(readFileSync(ipa))===digest,'changed_archive');
      return before;
    },()=>{
      phase='upload';
      execFileSync('app-store-connect',['publish','--path',ipa,'--enable-package-validation',
        '--altool-retries','1','--no-color'],{stdio:'pipe',timeout:8*60000,maxBuffer:8*1024*1024});
    },monitor,report);
  }finally{rmSync(work,{recursive:true,force:true});}
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(err=>{
  report('OWNER_DELIVERY_STOPPED',{phase,reason:/^[a-z0-9_]{1,48}$/.test(err.message)?err.message:'execution_error'});
  process.exitCode=1;
});
