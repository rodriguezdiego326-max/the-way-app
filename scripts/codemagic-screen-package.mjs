export const expectedModules={"src/screens/SermonRecordingDetailScreen.tsx":"6f0c28d53c89924deb7d165c0dbd31ffafe763e3890dc90317ecc7211580cd4e","src/screens/SermonTranscriptScreen.tsx":"0420d73f54e26b7dcb27f081239fb67dda87256d01a15336d62562846c09c6d7","src/hooks/useSermonTranscription.ts":"76c16bd75caaa3defceed118b2a1657601705ba2f2fac4b881e64adbf6387e63","src/hooks/useSermonInsights.ts":"d6312e9cfc94e8d31a875206b7ad44be7c3a765dc13b0499174ff59d4c24ceb9","src/lib/sermonTranscription.ts":"658b26363a06b3e19d7499ed3c67213ccc7b2c231d54fbbae12800d67ea887f9","src/lib/sermonRecorderNative.ts":"0135c9985d1bd36f7e5e35932414b002b3dbe0e9f285bcff0d67ad813ca3f075","src/lib/sermonRecordingStore.ts":"7bd9579ca23e36979830e4b6f485b845dd9954e064a2e2724cde15877dfdf839","src/lib/transcriptionCleanupRetry.ts":"ccee86bca6755551e7694f2d23db0b03934ccef913865b466d9af73cc37d7076","src/lib/transcriptionTempCleanup.ts":"f0cafbb2894b80324f95912d18b0ff1851812b5623bbb85245f6044b76c97e81","src/lib/transcriptionCleanupQueue.ts":"ef236de3aba12abcd76d7861de482150415268891a91d5bc4da1f4d88be689b4","src/components/sermon/SermonPlaybackPanel.tsx":"871c888cf47809c9ab3ce867acbda667bef2c502459f3c0d38e2b2c186298463","src/lib/i18n.tsx":"9cdf6d00b8406d75f83bb7189c6c4e3a5900651a44a38b7b558ac1d0d1092ec8"};
import {writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {createHash,createPublicKey,publicEncrypt,randomBytes,constants} from 'node:crypto';
import {pack} from './owner-package.mjs';
import {recipient} from './screen-transfer-public.mjs';
const check=(ok,message)=>{if(!ok)throw Error(message);};
const hash=b=>createHash('sha256').update(b).digest('hex');
export function validateReceipt(r,commit){
 check(r?.sourceCommit===commit&&r.bundleId==='com.rfgforge.solapath.staging'&&r.signedInternalOnly===true&&
  r.generatedAudioOnly===true&&r.nativeSplitting===true&&r.directCloudCheck===false&&r.deviceQualified===false&&
  r.releaseReady===false&&r.simulatedTransport===true&&Number.isSafeInteger(r.buildNumber)&&r.buildNumber>=339&&
  /^[a-f0-9]{64}$/.test(r.ipaSha256)&&r.longform?.length===2,'invalid_signing_receipt');
 for(const [i,f] of r.longform.entries())check(f.id==='61248115-0a13-48d4-8df6-8a72a331e20'+i&&
  f.lang===['en','es'][i]&&Math.abs(f.seconds-390)<=.05&&f.size>1024&&f.size<=5500000&&/^[a-f0-9]{64}$/.test(f.hash),
  'invalid_signed_long_audio');
 check(r.screenCheck?.cases===15&&r.screenCheck.actualIndexedDB===true&&r.simulatorCheck?.status==='PASS'&&
  r.simulatorCheck.sourceCommit===commit&&r.simulatorCheck.buildNumber===r.buildNumber&&r.simulatorCheck.simulator===true&&
  r.simulatorCheck.completedCaseCount===15&&r.simulatorCheck.passedCases?.length===15&&r.simulatorCheck.realProviderCalls===0,
  'invalid_screen_qualification');
 check(JSON.stringify(r.screenCheck.shippingModuleHashes)===JSON.stringify(expectedModules),'unreviewed_screen_sources');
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
