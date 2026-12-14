import {writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {createHash,createPublicKey,publicEncrypt,randomBytes,constants} from 'node:crypto';
import {pack} from './owner-package.mjs';
import {recipient} from './longform-transfer-public.mjs';
const check=(ok,message)=>{if(!ok)throw Error(message);};
const hash=b=>createHash('sha256').update(b).digest('hex');
export function validateReceipt(r,commit){
 check(r?.sourceCommit===commit&&r.bundleId==='com.rfgforge.solapath.staging'&&r.signedInternalOnly===true&&
  r.generatedAudioOnly===true&&r.nativeSplitting===true&&r.directCloudCheck===true&&r.deviceQualified===false&&
  r.releaseReady===false&&r.simulatedTransport===false&&Number.isSafeInteger(r.buildNumber)&&r.buildNumber>=333&&
  /^[a-f0-9]{64}$/.test(r.ipaSha256)&&r.longform?.length===2,'invalid_signing_receipt');
 for(const [i,f] of r.longform.entries())check(f.id==='61248115-0a13-48d4-8df6-8a72a331e20'+i&&
  f.lang===['en','es'][i]&&Math.abs(f.seconds-390)<=.05&&f.size>1024&&f.size<=5500000&&/^[a-f0-9]{64}$/.test(f.hash),
  'invalid_signed_long_audio');
 return r;
}
export function encryptArtifact(ipa,receipt,publicKey){
 check(hash(ipa)===receipt.ipaSha256,'ipa_digest_mismatch');
 const key=randomBytes(32);
 try{
  const encrypted=pack(ipa,receipt,key);
  const wrapped=publicEncrypt({key:publicKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256',
   oaepLabel:Buffer.from('SOLAPATH signed IPA '+receipt.ipaSha256)},key).toString('base64url');
  return {encrypted,wrapped,cipherHash:hash(encrypted),keyHash:hash(key)};
 }finally{key.fill(0);}
}
async function download(artifact,limit,fetcher){
 check(artifact&&Number.isSafeInteger(artifact.size_in_bytes)&&artifact.size_in_bytes>0&&artifact.size_in_bytes<=limit,
  'artifact_size_rejected');
 let url=new URL(artifact.short_lived_download_url),response;
 // Follow only HTTPS artifact-host redirects, without API tokens or cookies.
 for(let i=0;i<5;i++){
  check(url.protocol==='https:'&&!url.username&&!url.password&&
   /(^|\.)(codemagic\.io|amazonaws\.com|googleapis\.com)$/.test(url.hostname),'artifact_url_rejected');
  response=await fetcher(url,{redirect:'manual',credentials:'omit',signal:AbortSignal.timeout(120000)});
  if(![301,302,303,307,308].includes(response.status))break;
  check(response.headers.get('location'),'artifact_redirect_rejected');
  url=new URL(response.headers.get('location'),url);
 }
 check(response.ok,'artifact_download_failed');
 const chunks=[];let total=0;
 for await(const chunk of response.body){total+=chunk.length;check(total<=limit,'artifact_size_rejected');chunks.push(chunk);}
 check(total===artifact.size_in_bytes,'artifact_length_mismatch');
 return Buffer.concat(chunks);
}
export function receiptFromZip(raw){
 const folder=mkdtempSync(tmpdir()+'/solapath-receipt-');
 try{
  const file=folder+'/receipt.zip';writeFileSync(file,raw,{mode:0o600});
  const entries=execFileSync('unzip',['-Z1',file],{encoding:'utf8',maxBuffer:65536,timeout:10000}).trim().split('\n');
  const matches=entries.filter(p=>/(^|\/)verification[.]json$/.test(p)&&!p.startsWith('/')&&!p.split('/').includes('..'));
  check(matches.length===1,'ambiguous_receipt_archive');
  return execFileSync('unzip',['-p',file,matches[0]],{maxBuffer:65536,timeout:10000});
 }finally{rmSync(folder,{recursive:true,force:true});}
}
export async function collectEncrypted(build,receipt,commit,out,{fetcher=fetch}={}){
 const artifacts=build.artifacts;
 check(Array.isArray(artifacts),'missing_build_artifacts');
 const select=name=>{
  const a=artifacts.filter(x=>x.name.split('/').pop()===name);check(a.length===1,'ambiguous_build_artifact');return a[0];
 };
 let raw;
 if(artifacts.some(x=>x.name.split('/').pop()==='verification.json'))raw=await download(select('verification.json'),65536,fetcher);
 else{
  const zips=artifacts.filter(x=>/^the-way-app_\d+_artifacts[.]zip$/.test(x.name.split('/').pop()));
  check(zips.length===1,'ambiguous_receipt_archive');
  raw=receiptFromZip(await download(zips[0],2*1024*1024,fetcher));
 }
 const verified=validateReceipt(JSON.parse(raw),commit);
 if(receipt)check(JSON.stringify(verified)===JSON.stringify(receipt),'receipt_artifact_mismatch');
 receipt=verified;
 const ipa=await download(select('SOLAPATH-Staging-Recorder.ipa'),80*1024*1024,fetcher);
 const publicKey=createPublicKey({key:Buffer.from(recipient,'base64url'),type:'spki',format:'der'});
 const {encrypted,wrapped,cipherHash,keyHash}=encryptArtifact(ipa,receipt,publicKey);
 const file='Build'+receipt.buildNumber+'.ipa.enc';
 writeFileSync(out+'/'+file,encrypted,{flag:'wx'});
 writeFileSync(out+'/verification.json',raw,{flag:'wx'});
 writeFileSync(out+'/transfer.json',JSON.stringify({schemaVersion:1,buildId:build.id,source:commit,
  file,build:receipt.buildNumber,ipa:receipt.ipaSha256,size:ipa.length,receiptHash:hash(raw),cipherHash,keyHash,wrapped},null,2));
 ipa.fill(0);
 return receipt;
}
