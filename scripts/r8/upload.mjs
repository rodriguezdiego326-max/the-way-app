import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {writeFileSync,mkdirSync,mkdtempSync,readdirSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {makeToken} from '../staging-apple-api-auth.mjs';
import {verifyApple,verifyOwnerOnly} from './apple.mjs';

let digest;
const check=(ok,reason)=>{if(!ok)throw Error(reason);};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const report=(status,fields={})=>console.log(JSON.stringify({status,source:process.env.CM_COMMIT,build:368,...fields}));
let phase='context';

export function checkSigned(r,source,hash){
  const a=r?.audience;
  check(/^[a-f0-9]{40}$/.test(source) && /^[a-f0-9]{64}$/.test(hash) &&
    r?.source===source && r.build===368 && r.bundle==='com.rfgforge.solapath' &&
    r.internalOnly===true && r.physicalQualified===false && r.appleUploads===0 &&
    r.status==='TEST11_SIGNED' && r.ipaSha256===hash &&
    a?.status==='TEST11_INVENTORY' && a.build===368 && a.automaticGroups===1 &&
    a.automaticTesters===1 && a.distribution==='HOLD','invalid_signing_record');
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
  const deadline=Number(process.env.R8_START)+23*60000;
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
  check(e.CM_BRANCH==='codex/solapath-368-test11-owner-20261230' && e.REVIEWED_COMMIT===e.CM_COMMIT &&
    e.CM_COMMIT===execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim() &&
    !e.CM_TAG && !e.CM_PULL_REQUEST_NUMBER && !e.GITHUB_ACTIONS,'wrong_context');
  if(process.argv[2]==='preflight'){
    const a=await verifyOwnerOnly(read);
    check(a.automaticTesters===1 && a.build===368 && !a.assigned,'wrong_audience');
    mkdirSync('out/test11',{recursive:true});
    const receipt={...a,status:'TEST11_INVENTORY',distribution:'HOLD',automaticGroups:1,commit:e.CM_COMMIT};
    writeFileSync('out/test11/audience.json',JSON.stringify(receipt),{mode:0o600});
    report('OWNER_INVENTORY_VERIFIED',{automaticTesters:1});
    return;
  }
  check(process.argv[2]==='deliver','wrong_mode');
  phase='signature';
  const dir='out/test11/verified';
  const ipa=join(dir,'SOLAPATH-Test11-368.ipa');
  const signed=JSON.parse(readFileSync(join(dir,'signed.json'),'utf8'));
  digest=sha(readFileSync(ipa));
  checkSigned(signed,e.CM_COMMIT,digest);
  const work=mkdtempSync(join(tmpdir(),'owner368-'));
  try{
    const run=(cmd,args)=>execFileSync(cmd,args,{stdio:'pipe',timeout:60000});
    run('unzip',['-q',ipa,'-d',work]);
    const apps=readdirSync(join(work,'Payload')).filter(name=>name.endsWith('.app'));
    check(apps.length===1,'unexpected_apps');
    const app=join(work,'Payload',apps[0]);
    run('codesign',['--verify','--deep','--strict',app]);
    const info=JSON.parse(run('python3',['-c',`import sys,json,plistlib
with open(sys.argv[1],'rb') as f: info=plistlib.load(f)
print(json.dumps({k:v for k,v in info.items() if k.startswith(('CFBundleIdentifier','CFBundleVersion','CFBundleShortVersionString','Solapath','DTSDKName','ITSAppUsesNonExemptEncryption'))}))`,join(app,'Info.plist')]));
    check(info.CFBundleIdentifier==='com.rfgforge.solapath' && info.CFBundleVersion==='368' &&
      info.CFBundleShortVersionString==='0.3.1' && info.ITSAppUsesNonExemptEncryption===false &&
      info.DTSDKName==='iphoneos27.2' && !info.SolapathProductionCheckout &&
      !info.SolapathInternalCheckoutDiagnostic && !info.SolapathStagingFamilySandboxCheckout,'identity');
    phase='audience';
    await submitOnce(async()=>{
      const before=await verifyOwnerOnly(read);
      check(before.scope===signed.audience.scope,'audience_changed_before_upload');
      check(sha(readFileSync(ipa))===digest,'changed_archive');
      report('PRIOR_OWNER_SCOPE_CONFIRMED',{priorBuilds:[363]});
      return before;
    },()=>{
      check(Date.now()-Number(e.R8_START)<18*60000,'upload_window_closed');
      phase='upload';
      execFileSync('app-store-connect',['publish','--path',ipa,'--enable-package-validation',
        '--altool-retries','1','--no-color'],{stdio:'pipe',timeout:4*60000,maxBuffer:8*1024*1024});
    },monitor,report);
  }finally{rmSync(work,{recursive:true,force:true});}
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(err=>{
  report('OWNER_DELIVERY_STOPPED',{phase,reason:/^[a-z0-9_]{1,48}$/.test(err.message)?err.message:'execution_error'});
  process.exitCode=1;
});
