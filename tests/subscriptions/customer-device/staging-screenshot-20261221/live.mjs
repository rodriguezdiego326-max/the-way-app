import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,statSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {makeToken,resolvePrivateKey} from '../../../../scripts/staging-apple-api-auth.mjs';
import {inspectInventory,inventoryPaths,uploadLookup,verifySameInventory} from '../signing/apple-owner-preflight.mjs';
import {relationship,exactAssignment} from '../delivery/delivery-guards.mjs';
import {checkContext,inspectScreenshotSku,receipt,paths,need,BUILD} from './contract.mjs';
import {runOneAttempt} from './one-attempt.mjs';
const env=process.env,dir='out/staging-screenshot',priv=dir+'/private',ev=dir+'/evidence';
const git=x=>execFileSync('git',['rev-parse',x],{encoding:'utf8'}).trim();
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const journal=async(name,obj)=>{need(/^[a-z-]{1,40}$/.test(name),'wrong_journal');writeFileSync(ev+'/'+name+'.json',JSON.stringify(obj)+'\n',{flag:'wx',mode:0o600});};
async function main(){
 const source=git('HEAD'),tree=git('HEAD^{tree}');
 checkContext(env,source,tree,resolve('.'));
 const mode=process.argv[2];
 need(['preflight','recheck','deliver'].includes(mode),'wrong_mode');
 const start=Number(env.SCREENSHOT_STARTED_MS),deadline=start+24*60*1000;
 need(Number.isSafeInteger(start)&&start<=Date.now()&&deadline>Date.now(),'wrong_window');
 let candidateId=null,assignIssued=false;
 const allowed=new Set([...Object.values(inventoryPaths),...Object.values(paths),uploadLookup(BUILD)]);
 const detailsPaths=id=>['/v1/builds/'+id+'/app','/v1/builds/'+id+'/preReleaseVersion','/v1/builds/'+id+'/individualTesters?limit=200','/v1/builds/'+id+'/buildBetaDetail'];
 const request=async(path,method='GET',body)=>{
  if(method==='GET')need(body===undefined&&(allowed.has(path)||(candidateId&&detailsPaths(candidateId).includes(path))),'unapproved_apple_read');
  else{need(mode==='deliver','unapproved_assignment_mode');exactAssignment(path,method,body,candidateId,false,assignIssued);assignIssued=true;}
  const r=await fetch('https://api.appstoreconnect.apple.com'+path,{method,redirect:'error',credentials:'omit',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+makeToken(env),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  need(r.ok&&!r.redirected,'apple_request_denied');
  if(method==='POST')need(r.status===204,'assignment_receipt_uncertain');
  return r;
 };
 const get=async(path,one=false)=>{
  const r=await request(path),raw=await r.text();need(Buffer.byteLength(raw)<2*1024*1024,'apple_inventory_too_large');
  const v=JSON.parse(raw);need(!v.links?.next&&(one?v.data&&typeof v.data==='object'&&!Array.isArray(v.data):Array.isArray(v.data)),'incomplete_inventory');return v.data;
 };
 const preflight=async()=>receipt(await inspectInventory(path=>request(path)),await inspectScreenshotSku(get),source,tree);
 if(mode==='preflight'){
  need(process.argv.length===3,'wrong_arguments');
  mkdirSync(priv,{recursive:true,mode:0o700});mkdirSync(ev,{recursive:true,mode:0o700});
  const before=await preflight();writeFileSync(priv+'/preflight.json',JSON.stringify(before)+'\n',{flag:'wx',mode:0o600});
  await journal('preflight',{status:before.status,highest:before.highest,proposedBuild:before.proposedBuild,ownerCount:1,sku:before.sku,sourceCommit:source,purpose:before.purpose});
  return;
 }
 if(mode==='recheck'){
  need(process.argv.length===3,'wrong_arguments');
  const before=read(priv+'/preflight.json'),after=await preflight();
  verifySameInventory(before,after);
  need(before.skuDigest===after.skuDigest&&before.sourceTree===after.sourceTree,'screenshot_metadata_drift');
  await journal('pre-sign-recheck',{status:'SAME_SCREENSHOT_INVENTORY',sourceCommit:source});
  return;
 }
 need(process.argv.length===4,'wrong_arguments');
 const before=read(priv+'/preflight.json'),signed=read(priv+'/signed.json'),ipa=resolve(process.argv[3]);
 need(ipa.startsWith(resolve('ios/App/build/ios/ipa')+'/')&&ipa.endsWith('.ipa')&&statSync(ipa).isFile()&&statSync(ipa).size<1024*1024*1024,'wrong_local_ipa');
 const ipaSha=createHash('sha256').update(readFileSync(ipa)).digest('hex');
 const inventory=async()=>{
  const values=await Promise.all(Object.entries(inventoryPaths).map(async([name,path])=>[name,await get(path,name==='app')]));
  const obj=Object.fromEntries(values),candidate=obj.builds.filter(x=>x.attributes?.version===String(BUILD));
  need(candidate.length<=1&&(!candidate.length||/^[a-f0-9-]{36}$/i.test(candidate[0].id)),'ambiguous_candidate');
  if(candidate.length){need(!candidateId||candidateId===candidate[0].id,'candidate_identity_drift');candidateId=candidate[0].id;}
  return obj;
 };
 const details=async id=>{
  need(candidateId===id,'wrong_candidate_detail');
  const [app,version,testers,beta]=await Promise.all(detailsPaths(id).map((path,i)=>get(path,i!==2)));
  return {app,version,testers,beta};
 };
 const publish=async()=>{
  const isolated={PATH:env.PATH,HOME:env.HOME,TMPDIR:env.TMPDIR??'/tmp',LANG:'en_US.UTF-8',
   APP_STORE_CONNECT_ISSUER_ID:env.APP_STORE_CONNECT_ISSUER_ID,APP_STORE_CONNECT_KEY_IDENTIFIER:env.APP_STORE_CONNECT_KEY_IDENTIFIER,APP_STORE_CONNECT_PRIVATE_KEY:resolvePrivateKey(env)};
  const timeout=Math.min(240000,deadline-Date.now()-60000);need(timeout>=30000,'insufficient_upload_time');
  execFileSync('app-store-connect',['publish','--path',ipa,'--enable-package-validation','--altool-retries','1','--no-color'],{env:isolated,stdio:['ignore','ignore','ignore'],timeout});
 };
 const result=await runOneAttempt({before,signed,ipaSha,source,deadline},{now:Date.now,sleep,journal,preflight,publish,inventory,details,uploads:()=>get(uploadLookup(BUILD)),assign:(path,body)=>request(path,'POST',body)});
 console.log(JSON.stringify(result));if(result.status!=='OWNER_STAGING_SCREENSHOT_AVAILABLE')process.exitCode=1;
}
main().catch(e=>{console.error(/^[a-z_]+$/.test(e.message)?e.message:'screenshot_delivery_refused_or_requires_read_only_reconciliation');process.exitCode=1});
