// Exactly one owner-only Staging upload. No automatic group assignment.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {makeToken} from '../../../../scripts/staging-apple-api-auth.mjs';
import {inspectInventory} from '../signing/apple-owner-preflight.mjs';
import {verifyUploadEvidence} from './delivery-guards.mjs';
const need=(value,message)=>{if(!value)throw Error(message)};
const priorId='52e8a0e1-c3e6-4ad9-96c0-d0f313006394';
const branch='codex/solapath-staging-customer-device-sign-20261221';
const save=(path,object)=>writeFileSync(path,JSON.stringify(object)+'\n',{mode:0o600,flag:'wx'});
export function requireBuild(receipt){
 need(receipt.highest===355&&receipt.priorBuild===priorId&&receipt.proposedBuild===364,'build_364_inventory_drift');
}
export async function uploadOnce({before,signed,strict,ipaSha,source,fresh,saveAttempt,send,saveAccepted,clock=Date.now}){
 requireBuild(before);requireBuild(fresh);
 need(strict.bundleId===before.bundle&&strict.buildNumber===364&&strict.version==='0.3.1'&&strict.internalOnly===true&&strict.ipaSha256===ipaSha&&strict.signedResourcesMatchUnsigned===true&&strict.appleUploaded===false&&strict.physicalQualified===false,'strict_package_failed');
 const evidence=verifyUploadEvidence(before,fresh,signed,ipaSha,source);
 const started=new Date(clock()).toISOString();
 const attempt={...evidence,status:'UPLOAD_STARTED_364',uploadStartedAt:started,uploadAttempts:1};
 // Atomic non-overwriting file before touching Apple. An unknown outcome cannot be retried.
 saveAttempt(attempt);
 await send();
 const accepted={...attempt,status:'APPLE_364_UPLOAD_ACCEPTED',accepted:true,assignment:false,physicalQualified:false};
 saveAccepted(accepted);return accepted;
}
async function main(){
 const [receiptFile,signedFile,strictFile,ipa,artifactDirectory]=process.argv.slice(2),env=process.env;
 need(process.argv.length===7&&env.CM_BRANCH===branch&&env.CM_BUILD_DIR===resolve('.')&&!env.CM_TAG&&!env.CM_PULL_REQUEST_NUMBER&&!env.GITHUB_ACTIONS,'wrong_codemagic_context');
 const source=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
 need(env.CM_COMMIT===source&&env.CUSTOMER_REVIEWED_COMMIT===source,'wrong_reviewed_source');
 const read=p=>JSON.parse(readFileSync(p,'utf8'));
 const before=read(receiptFile),signed=read(signedFile),strict=read(strictFile);
 const fresh=await inspectInventory(path=>fetch('https://api.appstoreconnect.apple.com'+path,{method:'GET',redirect:'error',signal:AbortSignal.timeout(25000),headers:{Authorization:'Bearer '+makeToken(env)}}));fresh.sourceCommit=source;
 const ipaSha=createHash('sha256').update(readFileSync(ipa)).digest('hex');
 const result=await uploadOnce({before,signed,strict,ipaSha,source,fresh,saveAttempt:r=>save(resolve(artifactDirectory,'attempt.json'),r),send:()=>{
  try{execFileSync('app-store-connect',['publish','--path',ipa,'--enable-package-validation','--altool-retries','1','--no-color'],{stdio:['ignore','pipe','pipe'],timeout:6*60*1000});}
  catch{throw Error('upload_uncertain_read_only_inventory_required');}
 },saveAccepted:r=>save(resolve(artifactDirectory,'upload.json'),r)});
 console.log(JSON.stringify({status:result.status,buildNumber:364,accepted:true,assigned:false,physicalQualified:false}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error(/^[a-z_0-9]+$/.test(e.message)?e.message:'upload_364_refused');process.exitCode=1});
