// Review-only delivery assertions. No network, Apple token, writes, or signing.
// The actual one-attempt operator may call these before any separately approved
// upload/assignment; a passing assertion is not authorization to execute.
import {createHash} from 'node:crypto';
import {APP,BUNDLE,GROUP} from '../../../sermon-normal-app-delivery/owner.mjs';
import {planInventory,verifySameInventory} from '../signing/apple-owner-preflight.mjs';
const need=(ok,reason)=>{if(!ok)throw Error(reason)};
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const sha=x=>createHash('sha256').update(x).digest('hex');
export const relationship='/v1/betaGroups/'+GROUP+'/relationships/builds';
export function verifyUploadEvidence(before,after,signed,ipaSha,source){
 verifySameInventory(before,after);
 need(before.app===APP&&before.bundle===BUNDLE&&before.group===GROUP&&before.ownerCount===1&&before.automaticDistribution===false&&before.marketingVersion==='0.3.1'&&before.sourceCommit===source,'wrong_owner_receipt');
 need(signed.status==='LOCAL_SIGNED_STAGING_REVIEW'&&signed.sourceCommit===source&&signed.bundle===BUNDLE&&signed.buildNumber===before.proposedBuild&&signed.signedInternalOnly===true&&signed.signedResourcesMatchUnsigned===true&&signed.upload===false&&signed.assignment===false&&signed.physicalQualified===false&&hash(ipaSha)&&signed.ipaSha256===ipaSha,'signed_candidate_mismatch');
 return {source,buildNumber:signed.buildNumber,ipaSha256:ipaSha,inventoryDigest:before.inventoryDigest,oneAttempt:true};
}
export function verifyCandidate(row,details,upload,now){
 const started=Date.parse(upload.uploadStartedAt);
 need(Number.isFinite(started)&&started<=now&&now-started<=24*3600000&&row?.type==='builds'&&uuid(row.id)&&row.id!==upload.priorBuild&&row.attributes?.version===String(upload.buildNumber)&&row.attributes.processingState==='VALID'&&row.attributes.buildAudienceType==='INTERNAL_ONLY'&&row.attributes.expired===false,'wrong_processed_candidate');
 const uploaded=Date.parse(row.attributes.uploadedDate);
 need(Number.isFinite(uploaded)&&uploaded>=started-60000&&uploaded<=now+60000,'candidate_upload_time_mismatch');
 need(details.app?.id===APP&&details.app.type==='apps'&&details.version?.type==='preReleaseVersions'&&details.version.attributes?.version==='0.3.1'&&details.version.attributes?.platform==='IOS'&&Array.isArray(details.testers)&&details.testers.length===0,'wrong_candidate_app_version_or_testers');
 need(['READY_FOR_BETA_TESTING','IN_BETA_TESTING','READY_FOR_BETA_SUBMISSION'].includes(details.beta?.attributes?.internalBuildState),'wrong_candidate_beta_state');
 return row.id;
}
export function verifyPriorInventory(current,receipt,candidateId){
 const candidates=current.builds.filter(x=>x.attributes?.version===String(receipt.proposedBuild));
 need(candidates.length<=1&&(!candidates.length||candidates[0].id===candidateId),'ambiguous_candidate');
 const prior=planInventory({...current,builds:current.builds.filter(x=>x.id!==candidateId),assigned:current.assigned.filter(x=>x.id!==candidateId)});
 need(sha(JSON.stringify(prior))===receipt.inventoryDigest&&prior.proposedBuild===receipt.proposedBuild,'apple_inventory_drift');
 return {alreadyAssigned:current.assigned.some(x=>x.id===candidateId)};
}
export function exactAssignment(path,method,body,candidateId,alreadyAssigned,attempted){
 need(path===relationship&&method==='POST'&&uuid(candidateId)&&alreadyAssigned===false&&attempted===false&&JSON.stringify(body)===JSON.stringify({data:[{type:'builds',id:candidateId}]}),'unapproved_assignment');
}
