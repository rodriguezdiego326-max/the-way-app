// Manual, capped Staging workflow only. No external tester, App Review,
// production or purchase action. Only one upload command and one exact
// existing-group POST can be issued, and each requires an exclusive journal.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,statSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {makeToken,resolvePrivateKey} from '../../../../scripts/staging-apple-api-auth.mjs';
import {inspectInventory,inventoryPaths,uploadLookup,verifyApprovedInventory} from '../signing/apple-owner-preflight.mjs';
import {validateActivation} from '../signing/activation-contract.mjs';
import {digest,verifyBinding} from '../signing/fixture-binding.mjs';
import {runOneAttempt} from './one-attempt.mjs';
import {relationship,exactAssignment} from './delivery-guards.mjs';
const need=(ok,why)=>{if(!ok)throw Error(why)};
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const env=process.env,p='out/customer-device-private',e='out/customer-device-evidence';
const git=arg=>execFileSync('git',['rev-parse',arg],{encoding:'utf8'}).trim();
async function main(){
 need(process.argv.length===3&&env.CM_BUILD_DIR===resolve('.')&&!env.GITHUB_ACTIONS,'wrong_delivery_context');
 const source=git('HEAD'),tree=git('HEAD^{tree}');
 const activation=read(p+'/activation.json'),binding=read(p+'/binding.json'),host=read(p+'/host.json');
 need(activation.source===source&&activation.tree===tree&&activation.bindingSha256===digest(binding)&&activation.hostReceiptSha256===digest(host)&&activation.deadline===activation.observedAt+24*60*1000&&activation.observedAt<=Date.now()&&activation.deadline>Date.now(),'wrong_activation_state');
 validateActivation({env,source,tree,binding,receipt:host,key:env.SOLAPATH_CUSTOMER_DEVICE_PUBLIC_KEY,now:activation.observedAt});
 verifyBinding(binding,env.SOLAPATH_CUSTOMER_DEVICE_PUBLIC_KEY,{source,now:Date.now()});
 const before=read(p+'/apple-preflight.json'),signed=read(p+'/signed.json');
 verifyApprovedInventory(before,env.CUSTOMER_APPLE_INVENTORY_DIGEST);
 const ipa=resolve(process.argv[2]);
 need(ipa.startsWith(resolve('ios/App/build/ios/ipa')+'/')&&ipa.endsWith('.ipa')&&statSync(ipa).isFile()&&statSync(ipa).size<1024*1024*1024,'wrong_local_ipa');
 const ipaSha=createHash('sha256').update(readFileSync(ipa)).digest('hex');
 mkdirSync(e,{recursive:true,mode:0o700});
 const journal=async(name,record)=>{need(/^[a-z-]{1,40}$/.test(name),'wrong_journal');writeFileSync(e+'/'+name+'.json',JSON.stringify(record)+'\n',{flag:'wx',mode:0o600});};
 let candidateId=null,assignIssued=false;
 const reads=new Set([...Object.values(inventoryPaths),uploadLookup(365)]);
 const detailsPaths=id=>['/v1/builds/'+id+'/app','/v1/builds/'+id+'/preReleaseVersion','/v1/builds/'+id+'/individualTesters?limit=200','/v1/builds/'+id+'/buildBetaDetail'];
 const request=async(path,method='GET',body)=>{
  if(method==='GET')need(body===undefined&&(reads.has(path)||(candidateId&&detailsPaths(candidateId).includes(path))),'unapproved_apple_read');
  else{exactAssignment(path,method,body,candidateId,false,assignIssued);assignIssued=true;}
  const r=await fetch('https://api.appstoreconnect.apple.com'+path,{method,redirect:'error',credentials:'omit',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+makeToken(env),'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  need(r.ok&&!r.redirected,'apple_request_denied');
  if(method==='POST')need(r.status===204,'assignment_receipt_uncertain');
  return r;
 };
 const get=async(path,one=false)=>{
  const r=await request(path);const raw=await r.text();need(Buffer.byteLength(raw)<2*1024*1024,'apple_inventory_too_large');
  const v=JSON.parse(raw);need(!v.links?.next&&(one?v.data&&typeof v.data==='object'&&!Array.isArray(v.data):Array.isArray(v.data)),'incomplete_inventory');return v.data;
 };
 const inventory=async()=>{
  const values=await Promise.all(Object.entries(inventoryPaths).map(async([name,path])=>[name,await get(path,name==='app')]));
  const obj=Object.fromEntries(values),candidate=obj.builds.filter(x=>x.attributes?.version==='365');
  need(candidate.length<=1&&(!candidate.length||uuid(candidate[0].id)),'ambiguous_candidate');
  if(candidate.length){need(!candidateId||candidateId===candidate[0].id,'candidate_identity_drift');candidateId=candidate[0].id;}
  return obj;
 };
 const details=async id=>{
  need(candidateId===id&&uuid(id),'wrong_candidate_detail');
  const [app,version,testers,beta]=await Promise.all(detailsPaths(id).map((path,i)=>get(path,i!==2)));
  return {app,version,testers,beta};
 };
 const preflight=async()=>{
  const fresh=await inspectInventory(path=>request(path));fresh.sourceCommit=source;
  verifyApprovedInventory(fresh,env.CUSTOMER_APPLE_INVENTORY_DIGEST);return fresh;
 };
 const publish=async()=>{
  // Prevent ambient CLI flags (submit, groups, additional altool arguments)
  // from extending this action. Resolve only the existing Apple integration.
  const isolated={PATH:env.PATH,HOME:env.HOME,TMPDIR:env.TMPDIR??'/tmp',LANG:'en_US.UTF-8',
    APP_STORE_CONNECT_ISSUER_ID:env.APP_STORE_CONNECT_ISSUER_ID,APP_STORE_CONNECT_KEY_IDENTIFIER:env.APP_STORE_CONNECT_KEY_IDENTIFIER,
    APP_STORE_CONNECT_PRIVATE_KEY:resolvePrivateKey(env)};
  const timeout=Math.min(240000,activation.deadline-Date.now()-60000);
  need(timeout>=30000,'insufficient_upload_time');
  execFileSync('app-store-connect',['publish','--path',ipa,'--enable-package-validation','--altool-retries','1','--no-color'],{env:isolated,stdio:['ignore','ignore','ignore'],timeout});
 };
 const result=await runOneAttempt({before,signed,ipaSha,source,deadline:activation.deadline,hostExpiresAt:activation.hostExpiresAt},
    {now:Date.now,sleep,journal,preflight,publish,inventory,details,uploads:()=>get(uploadLookup(365)),assign:(path,body)=>request(path,'POST',body)});
 console.log(JSON.stringify(result));if(result.status!=='OWNER_INTERNAL_TESTFLIGHT_AVAILABLE')process.exitCode=1;
}
main().catch(err=>{console.error(/^[a-z_]+$/.test(err.message)?err.message:'delivery_refused_or_requires_read_only_reconciliation');process.exitCode=1});
