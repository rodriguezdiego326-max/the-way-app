import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {validateSigned,validateDelivery,generatedNativeHashes} from './integrated-physical-receipts.mjs';
import {APP,GROUP,BUNDLE,PRIOR} from './integrated-physical-inventory.mjs';
import {verifyOwnerReceipt} from './verify-integrated-physical-owner-receipt.mjs';
const old=JSON.parse(readFileSync(new URL('../tests/subscriptions/evidence/A17-INTEGRATED-PHYSICAL-UNSIGNED-PASS-2026-12-15.json',import.meta.url))).actual;
const source='5b314dde65f277bdfa36e5d27202afee06f1bc7c',hash='a'.repeat(64),id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const nativeSourceHashes={...old['physical-manifest.json'].nativeSourceHashes,...generatedNativeHashes(source)};
const binding={...old['physical-binding.json'],sourceCommit:source,nativeSourceHashes};
const bindingHash=createHash('sha256').update(JSON.stringify(binding,null,2)+'\n').digest('hex');
const manifest={...old['physical-manifest.json'],sourceCommit:source,nativeSourceHashes,generatedModuleManifestSha256:bindingHash};
const compileReceipt=kind=>({...old['physical-'+kind+'-compile.json'],sourceCommit:source,generatedModuleManifestSha256:bindingHash,compiledResourceHashes:{...old['physical-'+kind+'-compile.json'].compiledResourceHashes,'physical-binding.json':bindingHash}});
const signed={status:'INTEGRATED_FIXTURE_SIGNED_INTERNAL_ONLY',sourceCommit:source,qualifiedUnsignedSource:'50736f9e38a56689a3c4a9f6c9376be67cb54a66',buildNumber:6,version:'1.0',bundleId:BUNDLE,teamId:'7WQC9DJXPS',certSha256:'2e902ea4eb6e1ac1d492c48328d1d7613133ac9ac214e3e50f587a77fbaa9df1',ipaSha256:hash,signedExecutableSha256:hash,signedInternalOnly:true,privacyManifestVerified:true,existingDistributionCertificateMatched:true,signedResourcesMatchUnsigned:true,candidateOnly:true,physicalQualification:false,releaseReady:false,realProviderCalls:0,manifest,moduleBinding:binding,deviceCompile:compileReceipt('iphoneos'),simulatorCompile:compileReceipt('iphonesimulator'),simulatorRefusal:{...old['physical-simulator-blocked.json'],sourceCommit:source},speech:old['speech.json']};
const delivery={status:'FIXTURE_OWNER_ONLY_TESTFLIGHT_DELIVERED',sourceCommit:source,buildNumber:6,version:'1.0',buildId:id,priorBuildIds:[...PRIOR],priorBuildsPreserved:true,candidateOnly:true,ipaSha256:hash,fixtureSha256:manifest.fixtureSha256,audience:{appId:APP,bundleId:BUNDLE,groupId:GROUP,internalOnly:true,automaticDistribution:false,testerCount:1,testerIdSha256:'7d828f6c4e4ca59d4f73986811cfbca900e1412f08cc3199cf1ce9faace015fa'},processingState:'VALID',buildAudienceType:'INTERNAL_ONLY',internalBuildState:'IN_BETA_TESTING',individualTesters:0,appleUploads:1,appleAssignments:1,realProviderCalls:0,physicalQualification:false,releaseReady:false};

// Synthetic structure only, never on-device or authenticated proof.
const fixture=binding.fixtureSha256,cache=binding.cacheSha256,seed='b'.repeat(64),cases=binding.expectedScreenCases;
const controller={signed,delivery,codemagicBuildId:'6b2171dc50f74aa395778353',buildStatus:'finished'};
const physical={
 schemaVersion:1,scope:'INTEGRATED_GENERATED_PHYSICAL_FIXTURE',status:'PHYSICAL_FIXTURE_TEST_PASS',sourceCommit:source,buildNumber:6,bundleId:BUNDLE,cacheSha256:cache,generatedModuleManifestSha256:bindingHash,fixtureSha256:fixture,simulator:false,signingEligible:false,releaseReady:false,
 preparation:{legacyComplete:true,freshURLComplete:true,regularFile:true,fileBackupExcluded:true,directoryType:true,directoryBackupExcluded:true,directoryProtectionClaimed:false,activeTokenPreserved:true,copySha256:fixture,originalSha256:fixture},
 lock:{protectedDataUnavailable:true,freshDescriptorAttempted:true,freshDescriptorDenied:true,denialCategory:'permission_denied'},
 unlock:{protectedDataAvailable:true,freshDescriptorReadable:true,legacyComplete:true,freshURLComplete:true,fileBackupExcluded:true,copySha256:fixture,originalSha256:fixture},
 localShare:{selectedLocalVerifier:true,completed:true,selectedCopyOnly:true,sha256:fixture},
 restart:{first:{pid:100,nonce:'12345678-1234-4abc-8def-123456789abd'},second:{pid:101,nonce:'12345678-1234-4abc-8def-123456789abe'},persistedSeedSha256:seed,reopenedSeedSha256:seed,abandonedCopyExistedBeforeTermination:true,seedProtectedAndExcluded:true,sourceBoundSeed:true},
 recovery:Object.fromEntries(['abandonedCopyAbsent','originalsPreserved','peerPreserved','unboundPreserved','unreadablePreserved','cleanupIdempotent','nativePartsSwept','ownerScoped','readableAdoptionExplicit','transcriptionJournalSurvived','savedTranscriptPreserved','noRedispatch','deletionJournalSurvived','exactDeletionRecovered','accountErasureJournalSurvived','accountErasureExact','deviceExportSnapshot'].map(k=>[k,true])),
 passedCases:cases,
 boundaries:{generatedOnly:true,actualShippingBridge:true,actualIndexedDB:true,nativeSplitting:true,simulatedServices:true,interceptedTransport:true,realProviderCalls:0,microphoneCalls:0,externalShareCalls:0,actualAccountDeletion:false,normalAppReleaseQualified:false},
};

const digest=o=>createHash('sha256').update(JSON.stringify(o)).digest('hex');
test('synthetic owner receipt matches exact reviewed source and displayed hash but never authenticates hardware',()=>{const r=verifyOwnerReceipt(controller,physical,digest(physical));assert.equal(r.status,'STRUCTURE_VERIFIED_NOT_AUTHENTICATED');assert.equal(r.actualHardwareAuthenticated,false);assert.equal(r.releaseReady,false);assert.equal(r.ownerScreenshotReviewRequired,true)});
test('wrong Codemagic run or unfinished controller stops',()=>{for(const x of [{codemagicBuildId:'a'.repeat(24)},{buildStatus:'waiting'}])assert.throws(()=>verifyOwnerReceipt({...controller,...x},physical,digest(physical)))});
test('changed receipt digest stops',()=>assert.throws(()=>verifyOwnerReceipt(controller,physical,'f'.repeat(64))));
test('matching digest cannot rescue wrong source, duplicate case, same process or missing denial',()=>{for(const x of [{sourceCommit:'f'.repeat(40)},{passedCases:[...cases.slice(1),cases[1]]},{restart:{...physical.restart,second:physical.restart.first}},{lock:{...physical.lock,freshDescriptorDenied:false}}]){const bad={...physical,...x};assert.throws(()=>verifyOwnerReceipt(controller,bad,digest(bad)))}});
test('matching phone receipt cannot rescue invalid delivery',()=>assert.throws(()=>verifyOwnerReceipt({...controller,delivery:{...delivery,individualTesters:1}},physical,digest(physical))));
