import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {validateSigned,validateDelivery,generatedNativeHashes} from './integrated-physical-receipts.mjs';
import {APP,GROUP,BUNDLE,PRIOR} from './integrated-physical-inventory.mjs';
import {clientFor,requestAllowed} from './integrated-physical-owner-delivery.mjs';
const old=JSON.parse(readFileSync(new URL('../tests/subscriptions/evidence/A17-INTEGRATED-PHYSICAL-UNSIGNED-PASS-2026-12-15.json',import.meta.url))).actual;
const source='1'.repeat(40),hash='a'.repeat(64),id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const nativeSourceHashes={...old['physical-manifest.json'].nativeSourceHashes,...generatedNativeHashes(source)};
const binding={...old['physical-binding.json'],sourceCommit:source,nativeSourceHashes};
const bindingHash=createHash('sha256').update(JSON.stringify(binding,null,2)+'\n').digest('hex');
const manifest={...old['physical-manifest.json'],sourceCommit:source,nativeSourceHashes,generatedModuleManifestSha256:bindingHash};
const receipt=kind=>({...old['physical-'+kind+'-compile.json'],sourceCommit:source,generatedModuleManifestSha256:bindingHash,compiledResourceHashes:{...old['physical-'+kind+'-compile.json'].compiledResourceHashes,'physical-binding.json':bindingHash}});
const signed={status:'INTEGRATED_FIXTURE_SIGNED_INTERNAL_ONLY',sourceCommit:source,qualifiedUnsignedSource:'50736f9e38a56689a3c4a9f6c9376be67cb54a66',buildNumber:6,version:'1.0',bundleId:BUNDLE,teamId:'7WQC9DJXPS',certSha256:'2e902ea4eb6e1ac1d492c48328d1d7613133ac9ac214e3e50f587a77fbaa9df1',ipaSha256:hash,signedExecutableSha256:hash,signedInternalOnly:true,privacyManifestVerified:true,existingDistributionCertificateMatched:true,signedResourcesMatchUnsigned:true,candidateOnly:true,physicalQualification:false,releaseReady:false,realProviderCalls:0,manifest,moduleBinding:binding,deviceCompile:receipt('iphoneos'),simulatorCompile:receipt('iphonesimulator'),simulatorRefusal:{...old['physical-simulator-blocked.json'],sourceCommit:source},speech:old['speech.json']};
const delivery={status:'FIXTURE_OWNER_ONLY_TESTFLIGHT_DELIVERED',sourceCommit:source,buildNumber:6,version:'1.0',buildId:id,priorBuildIds:[...PRIOR],priorBuildsPreserved:true,candidateOnly:true,ipaSha256:hash,fixtureSha256:manifest.fixtureSha256,audience:{appId:APP,bundleId:BUNDLE,groupId:GROUP,internalOnly:true,automaticDistribution:false,testerCount:1,testerIdSha256:'7d828f6c4e4ca59d4f73986811cfbca900e1412f08cc3199cf1ce9faace015fa'},processingState:'VALID',buildAudienceType:'INTERNAL_ONLY',internalBuildState:'IN_BETA_TESTING',individualTesters:0,appleUploads:1,appleAssignments:1,realProviderCalls:0,physicalQualification:false,releaseReady:false};
test('synthetic matching signed/delivery receipts verify only as candidate',()=>{assert.deepEqual(validateDelivery(signed,delivery,source),{signed,delivery});assert.equal(signed.physicalQualification,false)});
test('actual signed source-specific native outputs verify and stale hashes still fail', () => {
 const evidence = JSON.parse(readFileSync(new URL('../tests/subscriptions/evidence/A17-INTEGRATED-PHYSICAL-SIGNED-PREUPLOAD-STOPPED-2026-12-15.json',import.meta.url)));
 const {signed:actual} = evidence.actual;
 assert.equal(validateSigned(actual,'d621cfa5c7c450582e58898ab806230e92ebca45'), actual);
 for (const file of ['SermonRecorderPlugin.swift','SermonTranscriptionParts.swift']) {
  const stale = old['physical-manifest.json'].nativeSourceHashes[file];
  assert.notEqual(stale,actual.manifest.nativeSourceHashes[file]);
  for (const field of ['manifest','moduleBinding']) {
   const altered = {...actual,[field]:{...actual[field],nativeSourceHashes:{...actual[field].nativeSourceHashes,[file]:stale}}};
   assert.throws(() => validateSigned(altered,actual.sourceCommit));
  }
 }
});
test('wrong source, version, certificate, scope and signing flag fail closed',()=>{for(const extra of [{sourceCommit:'2'.repeat(40)},{buildNumber:5},{bundleId:'com.rfgforge.solapath.staging'},{certSha256:hash},{signedInternalOnly:false},{physicalQualification:true},{realProviderCalls:1},{releaseReady:true},{candidateOnly:false},{secret:'synthetic'}])assert.throws(()=>validateSigned({...signed,...extra},source))});
test('shipping or harness hash, generated native/hash, compiled web and simulator status cannot drift',()=>{
 for(const extra of [{manifest:{...manifest,shippingModuleHashes:{}}},{manifest:{...manifest,harnessHashes:{}}},{manifest:{...manifest,nativeSourceHashes:{...nativeSourceHashes,'Probe.swift':hash}}},{moduleBinding:{...binding,expectedScreenCases:[]}},{deviceCompile:{...signed.deviceCompile,compiledResourceHashes:{...signed.deviceCompile.compiledResourceHashes,'main.js':hash}}},{simulatorCompile:{...signed.simulatorCompile,sourceCommit:'2'.repeat(40)}},{simulatorRefusal:{...signed.simulatorRefusal,status:'PASS'}},{speech:[signed.speech[0]]}])assert.throws(()=>validateSigned({...signed,...extra},source));
});
test('wrong audience count, assignment, old build, duplicate upload, IPA and release status reject',()=>{
 for(const extra of [{buildId:PRIOR[4]},{priorBuildIds:PRIOR.slice(0,4)},{ipaSha256:'b'.repeat(64)},{appleUploads:2},{appleAssignments:2},{individualTesters:1},{audience:{...delivery.audience,testerCount:2}},{audience:{...delivery.audience,automaticDistribution:true}},{buildAudienceType:'APP_STORE_ELIGIBLE'},{physicalQualification:true}])assert.throws(()=>validateDelivery(signed,{...delivery,...extra},source));
});
test('only approved paths and prior build cannot be assigned',()=>{requestAllowed('GET','/v1/apps/'+APP);assert.throws(()=>requestAllowed('GET','/v1/apps/6845691284'));assert.throws(()=>requestAllowed('POST','/v1/betaGroups/'+GROUP+'/relationships/builds',{data:[{type:'builds',id:PRIOR[4]}]},PRIOR[4]));});
test('POST uncertainty never retried, secret not exposed',async()=>{let calls=0;const c=clientFor(async()=>{calls++;throw Error('synthetic-secret')},()=> 'synthetic-token',async()=>{});await assert.rejects(()=>c.api('POST','/v1/betaGroups/'+GROUP+'/relationships/builds',{data:[{type:'builds',id}]},id),/assignment_uncertain/);assert.equal(calls,1);});
test('paged inventory rejected',async()=>{const c=clientFor(async()=>new Response(JSON.stringify({data:[],links:{next:'more'}})),()=> 'synthetic-token',async()=>{});await assert.rejects(()=>c.list('/v1/apps/'+APP+'/betaGroups?limit=200'),/paginated_or_invalid_inventory/);});
