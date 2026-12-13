// Recognize reviewed historical evidence only when its bytes and scoped source
// inputs still match. This neither reruns device checks nor attests hardware.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {ROOT,sha256} from './privacy-data-inventory.mjs';

const read=p=>readFileSync(resolve(ROOT,p),'utf8');
export const REVIEW_PATH='tests/subscriptions/staging-export/v4-reviewed-evidence.json';
const REVIEW_SHA256='8fdd45e4bd70fe711f572bd81566ae1ab7a5e5596a1353c92b293d00802298d4';
const base='tests/subscriptions/evidence/';
const cache=base+'BUILD305-PHYSICAL-CACHE-2026-12-12/';

export function retainedQualification({readSource=read,readEvidence=read}={}){
 const result={status:'RETAINED_EVIDENCE_UNVERIFIED',newHostedRuns:0,newDeviceRuns:0,
  v4FunctionalEvidenceRecognized:false,physicalCacheMilestoneComplete:false,issues:[],
  cryptographicDeviceAttestation:false,fullA17Pass:false,releaseReady:false};
 let manifest;
 try{
  const raw=readEvidence(REVIEW_PATH);assert.equal(sha256(raw),REVIEW_SHA256);
  manifest=JSON.parse(raw);assert.equal(manifest.schemaVersion,1);
 }catch{return {...result,issues:['reviewed_evidence_manifest_missing_or_changed']};}
 const verified={};
 for(const [name,group] of Object.entries(manifest.groups)){
  try{
   const records={};
   for(const [path,digest] of Object.entries(group.evidence)){
    const raw=readEvidence(path);assert.equal(sha256(raw),digest);records[path]=JSON.parse(raw);
   }
   for(const [path,digest] of Object.entries(group.sourceIdentity))assert.equal(sha256(readSource(path)),digest);
   verified[name]=records;
  }catch{result.issues.push(name+'_evidence_or_source_changed');}
 }
 if(verified.functional){
  const r=verified.functional,run=r[base+'A17-PUSH-RUN19-2026-12-12.json'],receipt=r[base+'A17-PUSH-RUN19-RECEIPT-2026-12-12.json'];
  const device=r[base+'A17-V4-BUILD299-DEVICE-STATUS-2026-12-12.json'];
  assert.equal(receipt.cases.length,26);assert.ok(receipt.cases.every(c=>c.pass===true));
  assert.equal(run.results.categories,50);assert.equal(run.results.allowedFields,442);
  assert.equal(device.ownerTestReports.length,6);
  result.v4FunctionalEvidenceRecognized=true;
  result.functional={hostedRun:run.run.id,hostedChecks:26,ownerReportedBuild:299,ownerReportedChecks:6,
   independentlyMatchedReturnedFiles:5,lastServerSessionCleanupAtUtc:device.serverSessionCleanup.checkedAtUtc,
   scope:'Retained genuine staging run, owner-reported actions, independently matched files and historical server cleanup. Not a new sign-in or current session observation.'};
 }
 if(verified.physicalCache){
  const r=verified.physicalCache,observation=r[cache+'returned-observation.json'],correlation=r[cache+'correlation.json'];
  const completion=r[cache+'completion.json'],delivery=r[cache+'delivery-receipt.json'];
  const signed=r[base+'A17-PHYSICAL-CACHE-BUILD305-INDEPENDENT-2026-12-12.json'];
  assert.equal(completion.status,'PHYSICAL_CACHE_MILESTONE_COMPLETE');
  assert.equal(completion.finishCheckOwnerConfirmed,true);assert.equal(completion.postFinishSignedOutOwnerConfirmed,true);
  assert.equal(completion.sourceCommit,observation.sourceCommit);assert.equal(delivery.sourceCommit,observation.sourceCommit);
  assert.equal(delivery.ipaSha256,signed.ipaSha256);assert.equal(correlation.signedIpaSha256,signed.ipaSha256);
  assert.equal(String(delivery.buildNumber),observation.app.build);
  assert.ok(Date.parse(delivery.completedAt)<Date.parse(observation.startedAt));
  assert.ok(Date.parse(observation.savedAt)<=Date.parse(correlation.checkedAtUtc));
  assert.ok(Date.parse(correlation.checkedAtUtc)<=Date.parse(completion.recordedAtUtc));
  result.physicalCacheMilestoneComplete=true;
  result.physicalCache={build:305,sourceCommit:completion.sourceCommit,completedAtUtc:completion.recordedAtUtc,
   reportSha256:completion.observationReportSha256,lifecycleObservations:2,filesBeforeEach:2,exportFilesAfterEach:0,
   cacheControlsPreserved:true,documentControlsPreserved:true,finalResetAndSignOut:'OWNER_REPORTED',
   postFinishNativeFilesystemIndependentlyInspected:false,
   scope:'Controlled synthetic files on resume and relaunch, correlated with signed/delivered build and owner reports. No exclusive deletion-cause proof, saved-copy recall, secure erasure or backup-disposal claim.'};
 }
 result.status=result.issues.length?'RETAINED_EVIDENCE_PARTIALLY_UNVERIFIED':'RETAINED_SCOPED_EVIDENCE_RECOGNIZED';
 result.manifestSha256=REVIEW_SHA256;
 result.evidenceDigests=Object.fromEntries(Object.values(manifest.groups).flatMap(g=>Object.entries(g.evidence)));
 return result;
}
