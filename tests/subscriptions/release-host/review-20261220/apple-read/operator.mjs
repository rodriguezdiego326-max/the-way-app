// One authorized read-only Codemagic API run. No DB connection, signing,
// publishing, purchase/refund, notification request, or raw result output.
import {createDecipheriv,createPrivateKey,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {AppStoreServerAPIClient,Environment,SignedDataVerifier} from '@apple/app-store-server-library';
import {bundle,project,validateTargetSet,proofCheck,validateStatus,digest} from './targets.mjs';
const cleanError=e=>Number.isInteger(e?.httpStatusCode)&&e.httpStatusCode>=400&&e.httpStatusCode<=599?'http_'+e.httpStatusCode:'sdk_or_verification_failure';
const safe=(name)=>{console.log(JSON.stringify({status:name}));process.exitCode=1};
async function main(){
 if(process.env.CM_BRANCH!=='codex/solapath-apple-history-read-20261220'||
    process.argv[2]!=='--authorized-read-only')return safe('wrong_scope');
 if(JSON.parse(readFileSync(new URL('../../../../../node_modules/@apple/app-store-server-library/package.json',import.meta.url),'utf8')).version!=='3.1.0')return safe('sdk_version');
 const {SOLAPATH_IAP_ISSUER_ID:issuer,SOLAPATH_IAP_KEY_ID:kid,SOLAPATH_IAP_PRIVATE_KEY:privateKey,SOLAPATH_HISTORY_ONETIME_INPUT:packet}=process.env;
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(issuer??'')||! /^[A-Z0-9]{10}$/.test(kid??'')||typeof packet!=='string'||packet.length>41000||typeof privateKey!=='string')return safe('credential_or_input_missing');
 try{const pk=createPrivateKey(privateKey);if(pk.asymmetricKeyType!=='ec'||pk.asymmetricKeyDetails?.namedCurve!=='prime256v1')return safe('credential_invalid');}catch{return safe('credential_invalid')}
 let s, encrypted;
 try{
  const parts=packet.split('.');
  if(parts.length!==4)throw Error();
  const [key,nonce,tag,ciphertext]=parts;
  encrypted={nonce,tag,ciphertext};
  if(! /^[0-9a-f]{64}$/.test(key)||! /^[0-9a-f]{24}$/.test(nonce)||! /^[0-9a-f]{32}$/.test(tag)||! /^[0-9a-f]+$/.test(ciphertext)||ciphertext.length>40000)throw Error();
  const decipher=createDecipheriv('aes-256-gcm',Buffer.from(key,'hex'),Buffer.from(encrypted.nonce,'hex'));
  decipher.setAAD(Buffer.from('solapath-isolated-apple-read-20261220-v1'));
  decipher.setAuthTag(Buffer.from(encrypted.tag,'hex'));
  const plain=Buffer.concat([decipher.update(Buffer.from(encrypted.ciphertext,'hex')),decipher.final()]);
  s=validateTargetSet(JSON.parse(plain.toString('utf8')),Date.now());plain.fill(0);
 }catch{return safe('encrypted_input_rejected')}
 const rootSrc=readFileSync(new URL('../../../../../supabase/functions/apple-subscription-sandbox/appleRoot.ts',import.meta.url),'utf8');
 const m=/export const appleRootG3 = "([A-Za-z0-9+/=]+)";/.exec(rootSrc);
 const root=Buffer.from(m?.[1]??'','base64');
 if(createHash('sha256').update(root).digest('hex')!=='63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179')return safe('root_mismatch');
 const api=new AppStoreServerAPIClient(privateKey,kid,issuer,bundle,Environment.SANDBOX);
 const verify=new SignedDataVerifier([root],true,Environment.SANDBOX,bundle);
 const evidence=[];
 let rejected=false;
 const result={status:'read_only_observed',scope:'Sandbox',targetSetDigest:digest(JSON.stringify(s)),sourceCheckedAt:s.checkedAt,requested:s.targets.length,evidence,subscription:null};
 for(const t of s.targets){
  const item={kind:t.kind,purchase:t.purchase,expiry:t.expiry,status:'unverified'};
  evidence.push(item);
  if(rejected){item.status='not_attempted_auth_rejected';continue}
  let response,jws,tx;
  try{response=await api.getTransactionInfo(t.transaction);}
  catch(e){item.status=cleanError(e);if(item.status==='http_401'||item.status==='http_403'||item.status==='http_429')rejected=true;continue;}
  try{
   jws=response?.signedTransactionInfo;
   if(typeof jws!=='string'||jws.length>65536||!/^[-\w]+\.[-\w]+\.[-\w]+$/.test(jws))throw Error();
   tx=await verify.verifyAndDecodeTransaction(jws);
  }catch{item.status='signature_unverified';continue}
  try{proofCheck(tx,t,s,Date.now());item.status='verified';item.proofSha256=digest(jws);item.appleSigned=tx.signedDate;}
  catch{item.status='signed_fields_mismatch'}
 }
 if(!rejected){
  try{
   const response=await api.getAllSubscriptionStatuses(s.original);
   const matches=(response?.data??[]).flatMap(g=>g.lastTransactions??[]).filter(x=>x.originalTransactionId===s.original);
   if(matches.length!==1)throw Error('status_scope');
   const entry=matches[0],t=entry.signedTransactionInfo,n=entry.signedRenewalInfo;
   if(typeof t!=='string'||typeof n!=='string'||t.length>65536||n.length>65536)throw Error('status_fields');
   const tx=await verify.verifyAndDecodeTransaction(t),renew=await verify.verifyAndDecodeRenewalInfo(n);
   result.subscription={status:'verified_identifiers',...validateStatus(tx,renew,entry,s,Date.now()),transactionProofSha256:digest(t),renewalProofSha256:digest(n)};
  }catch(e){result.subscription={status:cleanError(e)}}
 }else result.subscription={status:'not_attempted_auth_or_rate_limit'};
 result.verified=evidence.filter(x=>x.status==='verified').length;
 // Aggregate only; no keys, tokens, IDs, JWS or HTTP bodies.
 console.log(JSON.stringify(result));
 if(result.verified!==result.requested||result.subscription?.status!=='verified_identifiers')process.exitCode=1;
}
main().catch(()=>safe('unexpected_failure'));
