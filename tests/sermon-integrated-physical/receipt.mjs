// Test-only evidence contract. No I/O, signing, Apple API, or production state.
// A structured PASS is NOT authenticated hardware proof; an independently
// reviewed physical run, signed-package binding and owner screenshot remain
// necessary. Never use this verifier in place of the existing strict signer.
import assert from 'node:assert/strict';

const sha=/^[0-9a-f]{64}$/;
const commit=/^[0-9a-f]{40}$/;
const nonce=/^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/i;
const fields=(value, keys, label) => {
  assert.ok(value && typeof value==='object' && !Array.isArray(value), label);
  assert.deepEqual(Object.keys(value).sort(), [...keys].sort(), label+' fields');
};
const exact=(value,expected,label)=>assert.strictEqual(value,expected,label);
const digest=(value,label)=>assert.ok(typeof value==='string' && sha.test(value),label);
const yes=(value,label)=>exact(value,true,label);
const no=(value,label)=>exact(value,false,label);

export const PHYSICAL_SCOPE='INTEGRATED_GENERATED_PHYSICAL_FIXTURE';
const bindingFields=['sourceCommit','buildNumber','bundleId','signedArchiveSha256','cacheSha256','generatedModuleManifestSha256','fixtureSha256','expectedScreenCases'];
const protectionFields=['legacyComplete','freshURLComplete','regularFile','fileBackupExcluded','directoryType','directoryBackupExcluded','directoryProtectionClaimed','activeTokenPreserved','copySha256','originalSha256'];
const recoveryFields=['abandonedCopyAbsent','originalsPreserved','peerPreserved','unboundPreserved','unreadablePreserved','cleanupIdempotent','nativePartsSwept','ownerScoped','readableAdoptionExplicit','transcriptionJournalSurvived','savedTranscriptPreserved','noRedispatch','deletionJournalSurvived','exactDeletionRecovered','accountErasureJournalSurvived','accountErasureExact','deviceExportSnapshot'];
const boundaryFields=['generatedOnly','actualShippingBridge','actualIndexedDB','nativeSplitting','simulatedServices','interceptedTransport','realProviderCalls','microphoneCalls','externalShareCalls','actualAccountDeletion','normalAppReleaseQualified'];

function validateBinding(binding) {
  fields(binding,bindingFields,'independent signed package binding');
  assert.ok(typeof binding.sourceCommit==='string' && commit.test(binding.sourceCommit),'source commit');
  assert.ok(Number.isSafeInteger(binding.buildNumber) && binding.buildNumber>0,'actual build');
  assert.ok(typeof binding.bundleId==='string' && /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+){2,}$/.test(binding.bundleId),'bundle identifier');
  for(const key of ['signedArchiveSha256','cacheSha256','generatedModuleManifestSha256','fixtureSha256'])digest(binding[key],key);
  // The exact names come from reviewed source, not from the untrusted receipt.
  assert.ok(Array.isArray(binding.expectedScreenCases) && binding.expectedScreenCases.length===18,'18 reviewed case names');
  assert.ok(binding.expectedScreenCases.every(x=>typeof x==='string' && x.length>0 && x.length<=200),'reviewed case name');
  exact(new Set(binding.expectedScreenCases).size,18,'distinct reviewed case names');
}

function identity(value, label) {
  fields(value,['pid','nonce'],label);
  assert.ok(Number.isSafeInteger(value.pid) && value.pid>0,label+' pid');
  assert.ok(typeof value.nonce==='string' && nonce.test(value.nonce),label+' nonce');
}

// The expected object must be constructed independently from a reviewed signed
// package receipt and source manifest; do not derive it from device output.
// Archive digest is bound via the independently supplied expected binding, not
// a claim that a sandboxed iPhone can read its original uploaded IPA.
export function verifyPhysicalReceipt(receipt, expected) {
  validateBinding(expected);
  fields(receipt,['schemaVersion','scope','status','sourceCommit','buildNumber','bundleId','cacheSha256','generatedModuleManifestSha256','fixtureSha256','simulator','preparation','lock','unlock','localShare','restart','recovery','passedCases','boundaries','signingEligible','releaseReady'],'physical receipt');
  exact(receipt.schemaVersion,1,'schema');
  exact(receipt.scope,PHYSICAL_SCOPE,'scope');
  exact(receipt.status,'PHYSICAL_FIXTURE_TEST_PASS','status');
  for(const key of ['sourceCommit','buildNumber','bundleId','cacheSha256','generatedModuleManifestSha256','fixtureSha256'])exact(receipt[key],expected[key],key);
  no(receipt.simulator,'must not be simulator');
  // A generated-only physical test never authorizes signing or production.
  no(receipt.signingEligible,'not a signing receipt');
  no(receipt.releaseReady,'not release qualified');

  const p=receipt.preparation;
  fields(p,protectionFields,'preparation');
  for(const field of protectionFields.slice(0,6))yes(p[field],field);
  no(p.directoryProtectionClaimed,'no directory protection claim');
  yes(p.activeTokenPreserved,'active token preserved');
  exact(p.copySha256,expected.fixtureSha256,'prepared copy bytes');
  exact(p.originalSha256,expected.fixtureSha256,'prepared original bytes');

  const l=receipt.lock;
  fields(l,['protectedDataUnavailable','freshDescriptorAttempted','freshDescriptorDenied','denialCategory'],'lock');
  for(const field of ['protectedDataUnavailable','freshDescriptorAttempted','freshDescriptorDenied'])yes(l[field],field);
  assert.ok(['permission_denied','operation_not_permitted'].includes(l.denialCategory),'bounded lock denial');
  const u=receipt.unlock;
  fields(u,['protectedDataAvailable','freshDescriptorReadable','legacyComplete','freshURLComplete','fileBackupExcluded','copySha256','originalSha256'],'unlock');
  for(const field of ['protectedDataAvailable','freshDescriptorReadable','legacyComplete','freshURLComplete','fileBackupExcluded'])yes(u[field],field);
  exact(u.copySha256,expected.fixtureSha256,'unlocked copy bytes');
  exact(u.originalSha256,expected.fixtureSha256,'unlocked original bytes');
  const share=receipt.localShare;
  fields(share,['selectedLocalVerifier','completed','selectedCopyOnly','sha256'],'local share');
  for(const field of ['selectedLocalVerifier','completed','selectedCopyOnly'])yes(share[field],field);
  exact(share.sha256,expected.fixtureSha256,'local share bytes');

  const restart=receipt.restart;
  fields(restart,['first','second','persistedSeedSha256','reopenedSeedSha256','abandonedCopyExistedBeforeTermination','seedProtectedAndExcluded','sourceBoundSeed'],'restart');
  identity(restart.first,'first process');identity(restart.second,'second process');
  assert.notEqual(restart.first.pid,restart.second.pid,'distinct pids');
  assert.notEqual(restart.first.nonce.toUpperCase(),restart.second.nonce.toUpperCase(),'distinct nonces');
  digest(restart.persistedSeedSha256,'persisted seed hash');
  exact(restart.reopenedSeedSha256,restart.persistedSeedSha256,'reopened seed bytes');
  for(const field of ['abandonedCopyExistedBeforeTermination','seedProtectedAndExcluded','sourceBoundSeed'])yes(restart[field],field);

  fields(receipt.recovery,recoveryFields,'recovery');
  for(const field of recoveryFields)yes(receipt.recovery[field],field);
  assert.deepEqual(receipt.passedCases,expected.expectedScreenCases,'exact reviewed cases in order');
  fields(receipt.boundaries,boundaryFields,'boundaries');
  for(const field of boundaryFields.slice(0,6))yes(receipt.boundaries[field],field);
  for(const field of ['realProviderCalls','microphoneCalls','externalShareCalls'])exact(receipt.boundaries[field],0,field);
  no(receipt.boundaries.actualAccountDeletion,'no actual account deletion');
  no(receipt.boundaries.normalAppReleaseQualified,'no normal app release claim');

  return Object.freeze({
    status:'STRUCTURE_VERIFIED_NOT_AUTHENTICATED',
    scope:PHYSICAL_SCOPE,
    sourceCommit:expected.sourceCommit,
    buildNumber:expected.buildNumber,
    signedArchiveSha256:expected.signedArchiveSha256,
    actualHardwareAuthenticated:false,
    signingEligible:false,
    releaseReady:false,
  });
}
