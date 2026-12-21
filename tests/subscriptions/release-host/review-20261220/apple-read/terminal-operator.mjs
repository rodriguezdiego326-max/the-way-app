// One bounded Apple Sandbox GET-only run. Do not print any credentials, identifiers,
// signed payloads or response bodies. No DB write or signing/publishing mechanism.
import {createHash,createPrivateKey} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {AppStoreServerAPIClient,Environment,SignedDataVerifier} from '@apple/app-store-server-library';
import {bundle,project,product,validateTargetSet,proofCheck,validateStatus,digest} from './targets.mjs';
const url='https://axlfbhiedcrefyffmfvs.supabase.co/functions/v1/staging-terminal-proof-once';
const safeError=e=>Number.isInteger(e?.httpStatusCode)&&e.httpStatusCode>=400&&e.httpStatusCode<=599?'http_'+e.httpStatusCode:'sdk_or_verification_failure';
const requireOk=(v)=>{if(!v)throw Error('scope')};
async function main(){
 requireOk(process.env.CM_BRANCH==='codex/solapath-apple-terminal-read-20261220'&&process.argv[2]==='--authorized-read-only');
 requireOk(JSON.parse(readFileSync(new URL('../../../../../node_modules/@apple/app-store-server-library/package.json',import.meta.url),'utf8')).version==='3.1.0');
 const {SOLAPATH_IAP_ISSUER_ID:issuer,SOLAPATH_IAP_KEY_ID:kid,SOLAPATH_IAP_PRIVATE_KEY:privateKey,SOLAPATH_TERMINAL_ONCE:ticket}=process.env;
 requireOk(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(issuer??'')&&/^[A-Z0-9]{10}$/.test(kid??'')&&/^[a-f0-9]{64}$/.test(ticket??''));
 const pk=createPrivateKey(privateKey);requireOk(pk.asymmetricKeyType==='ec'&&pk.asymmetricKeyDetails?.namedCurve==='prime256v1');
 const rootSrc=readFileSync(new URL('../../../../../supabase/functions/apple-subscription-sandbox/appleRoot.ts',import.meta.url),'utf8');
 const root=Buffer.from(/export const appleRootG3 = "([A-Za-z0-9+/=]+)";/.exec(rootSrc)?.[1]??'','base64');
 requireOk(createHash('sha256').update(root).digest('hex')==='63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179');
 const res=await fetch(url,{method:'POST',redirect:'error',headers:{authorization:'Bearer '+ticket},signal:AbortSignal.timeout(15000)});
 if(!res.ok){console.log(JSON.stringify({status:'protected_projection_denied',http:res.status}));process.exitCode=1;return}
 const data=await res.json(), now=Date.now();
 requireOk(data?.old?.eligible===true&&Array.isArray(data.old.targets)&&data.old.targets.length===6&&now>=data.old.checkedAt&&now-data.old.checkedAt<60000);
 function scope(list,checkedAt){
  const account=list[0].account, original=list[0].original;
  requireOk(list.every(t=>t.account===account&&t.original===original));
  return validateTargetSet({version:1,project,bundle,product,account,original,checkedAt,targets:list.map(({account,original,...t})=>t)},now)
 }
 const old=scope(data.old.targets,data.old.checkedAt);
 requireOk(old.targets.every(t=>t.expiry<now));
 const newSet=data.fresh?.eligible===true?scope(data.fresh.targets,data.fresh.checkedAt):null;
 if(newSet)requireOk(newSet.targets.length===1&&newSet.account===old.account&&newSet.original!==old.original&&newSet.targets[0].kind==='successor');
 const api=new AppStoreServerAPIClient(privateKey,kid,issuer,bundle,Environment.SANDBOX);
 const verifier=new SignedDataVerifier([root],true,Environment.SANDBOX,bundle);
 let blocked=false;
 async function observe(s,terminal){
  const items=[];
  for(const t of s.targets){
   const item={kind:t.kind,purchase:t.purchase,expiry:t.expiry,status:'unverified'};items.push(item);
   if(blocked){item.status='not_attempted';continue}
   let raw;
   try{raw=(await api.getTransactionInfo(t.transaction)).signedTransactionInfo}
   catch(e){item.status=safeError(e);blocked=['http_401','http_403','http_429'].includes(item.status);continue}
   try{
    requireOk(typeof raw==='string'&&raw.length<=65536&&/^[-\w]+\.[-\w]+\.[-\w]+$/.test(raw));
    const tx=await verifier.verifyAndDecodeTransaction(raw);
    proofCheck(tx,t,s,Date.now());item.status='verified';item.proofSha256=digest(raw);item.signed=tx.signedDate;
   }catch{item.status='signature_or_fields_unverified'}
  }
  let status={status:'not_attempted'};
  if(!blocked)try{
   const reply=await api.getAllSubscriptionStatuses(s.original);
   const m=(reply?.data??[]).flatMap(g=>g.lastTransactions??[]).filter(r=>r.originalTransactionId===s.original);
   if(m.length!==1){status={status:'exact_lineage_status_not_returned'};}
   else{
    const entry=m[0], raw=entry.signedTransactionInfo, renewalRaw=entry.signedRenewalInfo;
    requireOk(typeof raw==='string'&&raw.length<=65536&&typeof renewalRaw==='string'&&renewalRaw.length<=65536);
    const tx=await verifier.verifyAndDecodeTransaction(raw),rn=await verifier.verifyAndDecodeRenewalInfo(renewalRaw);
    const info=validateStatus(tx,rn,entry,s,Date.now());
    let exactTerminal=false;
    if(terminal&&info.appleStatus===2&&info.revoked===false&&info.paidEnd<Date.now()&&info.graceDeadline===null&&info.billingRetry!==true){
     proofCheck(tx,s.targets.at(-1),s,Date.now());exactTerminal=true;
    }
    status={status:'verified',...info,exactTerminal,transactionProofSha256:digest(raw),renewalProofSha256:digest(renewalRaw)};
   }
  }catch(e){status={status:safeError(e)}}
  return {requested:items.length,verified:items.filter(x=>x.status==='verified').length,items,subscription:status};
 }
 const history=await observe(old,true),fresh=newSet?await observe(newSet,false):{status:'scope_not_eligible'};
 console.log(JSON.stringify({status:'read_only_observed',history,fresh}));
 if(history.verified!==6||history.subscription.exactTerminal!==true||!newSet||fresh.verified!==1||fresh.subscription.status!=='verified')process.exitCode=1;
}
main().catch(()=>{console.log(JSON.stringify({status:'protected_read_rejected'}));process.exitCode=1});
