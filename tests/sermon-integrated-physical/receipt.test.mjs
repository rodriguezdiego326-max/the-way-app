import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verifyPhysicalReceipt,PHYSICAL_SCOPE} from './receipt.mjs';
const source='a'.repeat(40), fixture='b'.repeat(64), cache='c'.repeat(64), manifest='d'.repeat(64), seed='e'.repeat(64);
const cases=Array.from({length:18},(_,i)=>'Reviewed synthetic case '+(i+1));
const expected={sourceCommit:source,buildNumber:6,bundleId:'example.fixture.test',signedArchiveSha256:'f'.repeat(64),cacheSha256:cache,generatedModuleManifestSha256:manifest,fixtureSha256:fixture,expectedScreenCases:cases};
const receipt={
 schemaVersion:1,scope:PHYSICAL_SCOPE,status:'PHYSICAL_FIXTURE_TEST_PASS',sourceCommit:source,buildNumber:6,bundleId:expected.bundleId,cacheSha256:cache,generatedModuleManifestSha256:manifest,fixtureSha256:fixture,simulator:false,signingEligible:false,releaseReady:false,
 preparation:{legacyComplete:true,freshURLComplete:true,regularFile:true,fileBackupExcluded:true,directoryType:true,directoryBackupExcluded:true,directoryProtectionClaimed:false,activeTokenPreserved:true,copySha256:fixture,originalSha256:fixture},
 lock:{protectedDataUnavailable:true,freshDescriptorAttempted:true,freshDescriptorDenied:true,denialCategory:'permission_denied'},
 unlock:{protectedDataAvailable:true,freshDescriptorReadable:true,legacyComplete:true,freshURLComplete:true,fileBackupExcluded:true,copySha256:fixture,originalSha256:fixture},
 localShare:{selectedLocalVerifier:true,completed:true,selectedCopyOnly:true,sha256:fixture},
 restart:{first:{pid:100,nonce:'12345678-1234-4abc-8def-123456789abd'},second:{pid:101,nonce:'12345678-1234-4abc-8def-123456789abe'},persistedSeedSha256:seed,reopenedSeedSha256:seed,abandonedCopyExistedBeforeTermination:true,seedProtectedAndExcluded:true,sourceBoundSeed:true},
 recovery:Object.fromEntries(['abandonedCopyAbsent','originalsPreserved','peerPreserved','unboundPreserved','unreadablePreserved','cleanupIdempotent','nativePartsSwept','ownerScoped','readableAdoptionExplicit','transcriptionJournalSurvived','savedTranscriptPreserved','noRedispatch','deletionJournalSurvived','exactDeletionRecovered','accountErasureJournalSurvived','accountErasureExact','deviceExportSnapshot'].map(k=>[k,true])),
 passedCases:cases,
 boundaries:{generatedOnly:true,actualShippingBridge:true,actualIndexedDB:true,nativeSplitting:true,simulatedServices:true,interceptedTransport:true,realProviderCalls:0,microphoneCalls:0,externalShareCalls:0,actualAccountDeletion:false,normalAppReleaseQualified:false},
};
test('complete synthetic example validates structure only; never grants actual authentication or release',()=>{
  const result=verifyPhysicalReceipt(receipt,expected);
  assert.equal(result.status,'STRUCTURE_VERIFIED_NOT_AUTHENTICATED');
  assert.equal(result.actualHardwareAuthenticated,false);
  assert.equal(result.signingEligible,false);
  assert.equal(result.releaseReady,false);
});
function rejects(label,fn){test(label,()=>{const r=structuredClone(receipt),e=structuredClone(expected);fn(r,e);assert.throws(()=>verifyPhysicalReceipt(r,e));});}
rejects('simulator-only receipt',r=>{r.simulator=true;});
rejects('recovery-only scope',r=>{r.scope='SIMULATOR_RECOVERY_ONLY';});
rejects('recovery-only status',r=>{r.status='RECOVERY_ONLY_PASS';});
rejects('release claim',r=>{r.releaseReady=true;});
rejects('signer claim',r=>{r.signingEligible=true;});
for(const field of ['sourceCommit','buildNumber','bundleId','cacheSha256','generatedModuleManifestSha256','fixtureSha256'])rejects('incorrect package binding '+field,r=>{r[field]='mismatch';});
rejects('missing independent archive digest',(r,e)=>{delete e.signedArchiveSha256;});
rejects('malformed archive digest',(r,e)=>{e.signedArchiveSha256='not a digest';});
for(const field of ['legacyComplete','freshURLComplete','regularFile','fileBackupExcluded','directoryType','directoryBackupExcluded','activeTokenPreserved'])rejects('missing preparation '+field,r=>{r.preparation[field]=false;});
rejects('directory protection overclaim',r=>{r.preparation.directoryProtectionClaimed=true;});
for(const field of ['copySha256','originalSha256'])rejects('prepared wrong bytes '+field,r=>{r.preparation[field]=seed;});
for(const field of ['protectedDataUnavailable','freshDescriptorAttempted','freshDescriptorDenied'])rejects('incomplete lock '+field,r=>{r.lock[field]=false;});
rejects('unclassified lock denial',r=>{r.lock.denialCategory='other';});
for(const field of ['protectedDataAvailable','freshDescriptorReadable','legacyComplete','freshURLComplete','fileBackupExcluded'])rejects('incomplete unlock '+field,r=>{r.unlock[field]=false;});
for(const field of ['copySha256','originalSha256'])rejects('wrong reopened bytes '+field,r=>{r.unlock[field]=seed;});
for(const field of ['selectedLocalVerifier','completed','selectedCopyOnly'])rejects('local share '+field,r=>{r.localShare[field]=false;});
rejects('share wrong bytes',r=>{r.localShare.sha256=seed;});
rejects('same PID',r=>{r.restart.second.pid=r.restart.first.pid;});
rejects('same nonce with different case',r=>{r.restart.second.nonce=r.restart.first.nonce.toUpperCase();});
rejects('bad PID',r=>{r.restart.second.pid=0;});
rejects('bad nonce',r=>{r.restart.second.nonce='not nonce';});
rejects('changed seed',r=>{r.restart.reopenedSeedSha256=fixture;});
for(const field of ['abandonedCopyExistedBeforeTermination','seedProtectedAndExcluded','sourceBoundSeed'])rejects('restart incomplete '+field,r=>{r.restart[field]=false;});
for(const field of Object.keys(receipt.recovery))rejects('recovery incomplete '+field,r=>{r.recovery[field]=false;});
rejects('one case missing',r=>{r.passedCases.pop();});
rejects('duplicated case',r=>{r.passedCases[1]=r.passedCases[0];});
rejects('cases reordered',r=>{r.passedCases.reverse();});
rejects('expected duplicate case',(r,e)=>{e.expectedScreenCases[1]=e.expectedScreenCases[0];});
for(const field of ['generatedOnly','actualShippingBridge','actualIndexedDB','nativeSplitting','simulatedServices','interceptedTransport'])rejects('boundary '+field,r=>{r.boundaries[field]=false;});
for(const field of ['realProviderCalls','microphoneCalls','externalShareCalls'])rejects('nonzero '+field,r=>{r.boundaries[field]=1;});
rejects('real deletion claim',r=>{r.boundaries.actualAccountDeletion=true;});
rejects('normal release claim',r=>{r.boundaries.normalAppReleaseQualified=true;});
rejects('unexpected secret field',r=>{r.unexpected='not allowed';});
rejects('missing nested fields',r=>{delete r.restart.sourceBoundSeed;});
rejects('truthy not boolean',r=>{r.recovery.noRedispatch='true';});

test('authenticated combined recovery-only receipt is NOT a physical proof',()=>{
  const evidence=JSON.parse(readFileSync(new URL('../subscriptions/evidence/A17-COMBINED-DURABLE-RECOVERY-PASS-2026-12-15.json',import.meta.url),'utf8'));
  assert.equal(evidence.actualReceipt.status,'RECOVERY_ONLY_PASS');
  assert.equal(evidence.actualReceipt.completedCaseCount,18);
  assert.throws(()=>verifyPhysicalReceipt(evidence.actualReceipt,expected));
});
