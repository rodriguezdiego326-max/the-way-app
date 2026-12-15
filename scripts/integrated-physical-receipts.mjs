import assert from 'node:assert/strict';
import {readFileSync as read} from 'node:fs';
import {createHash} from 'node:crypto';
import {physicalProbe} from '../tests/sermon-integrated-physical/transform.mjs';
import {generatedRecorderSources} from './integrated-physical-generated-native.mjs';
import {APP,BUNDLE,GROUP,PRIOR,BUILD} from './integrated-physical-inventory.mjs';
const q='50736f9e38a56689a3c4a9f6c9376be67cb54a66', cert='2e902ea4eb6e1ac1d492c48328d1d7613133ac9ac214e3e50f587a77fbaa9df1';
const root=new URL('../',import.meta.url);
const previous=JSON.parse(read(new URL('tests/subscriptions/evidence/A17-INTEGRATED-PHYSICAL-UNSIGNED-PASS-2026-12-15.json',root))).actual;
const original=previous['physical-manifest.json'],oldBinding=previous['physical-binding.json'];
const hash=x=>createHash('sha256').update(x).digest('hex');
const hex=x=>assert.match(x,/^[0-9a-f]{64}$/);
const keys=(o,k)=>assert.deepEqual(Object.keys(o).sort(),k.split(',').sort());
export function probeHash(source){
 const template=read(new URL('tests/sermon-screen-device/Probe.swift',root),'utf8'),helper=read(new URL('tests/sermon-integrated-physical/PhysicalProof.swift',root),'utf8');
 return hash(physicalProbe(template,helper,source,6));
}
export function generatedNativeHashes(source) {
 const folder=new URL('plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/',root);
 const plugin=read(new URL('SermonRecorderPlugin.swift',folder),'utf8');
 const parts=read(new URL('SermonTranscriptionParts.swift',folder),'utf8');
 const generated=generatedRecorderSources(plugin,parts,source.slice(0,12));
 return {...Object.fromEntries(Object.entries(generated).map(([file,contents])=>[file,hash(contents)])),'Probe.swift':probeHash(source)};
}
export function validateSigned(s,source){
 assert.match(source,/^[0-9a-f]{40}$/);
 keys(s,'status,sourceCommit,qualifiedUnsignedSource,buildNumber,version,bundleId,teamId,certSha256,ipaSha256,signedExecutableSha256,signedInternalOnly,privacyManifestVerified,existingDistributionCertificateMatched,signedResourcesMatchUnsigned,candidateOnly,physicalQualification,releaseReady,realProviderCalls,manifest,moduleBinding,deviceCompile,simulatorCompile,simulatorRefusal,speech');
 assert.deepEqual([s.status,s.sourceCommit,s.qualifiedUnsignedSource,s.buildNumber,s.version,s.bundleId,s.teamId,s.certSha256],['INTEGRATED_FIXTURE_SIGNED_INTERNAL_ONLY',source,q,6,'1.0',BUNDLE,'7WQC9DJXPS',cert]);
 for(const k of ['signedInternalOnly','privacyManifestVerified','existingDistributionCertificateMatched','signedResourcesMatchUnsigned','candidateOnly'])assert.equal(s[k],true,k);
 for(const k of ['physicalQualification','releaseReady'])assert.equal(s[k],false,k);
 assert.equal(s.realProviderCalls,0);
 hex(s.ipaSha256);hex(s.signedExecutableSha256);
 const {manifest:m,moduleBinding:b,deviceCompile:i,simulatorCompile:j,simulatorRefusal:r,speech}=s;
 for(const [file,digest] of Object.entries(generatedNativeHashes(q))) {
  assert.equal(digest,original.nativeSourceHashes[file],file+' differs from qualified unsigned generation');
 }
 const native={...original.nativeSourceHashes,...generatedNativeHashes(source)};
 // Only source-bound generated artifacts and generated speech may differ.
 for(const k of ['generatedModuleManifestSha256','webBundleSha256','fixtureSha256'])hex(m[k]);
 assert.deepEqual(m,{...original,sourceCommit:source,nativeSourceHashes:native,generatedModuleManifestSha256:m.generatedModuleManifestSha256,webBundleSha256:m.webBundleSha256,fixtureSha256:m.fixtureSha256});
 assert.deepEqual(b,{...oldBinding,sourceCommit:source,nativeSourceHashes:native,fixtureSha256:m.fixtureSha256});
 assert.equal(hash(JSON.stringify(b,null,2)+'\n'),m.generatedModuleManifestSha256);
 const res=i.compiledResourceHashes;
 for(const name of ['sample-en.m4a','sample-es.m4a','main.js','physical-binding.json','screen.css','index.html','cordova.js','cordova_plugins.js'])hex(res[name]);
 assert.deepEqual(Object.keys(res).sort(),Object.keys(previous['physical-iphoneos-compile.json'].compiledResourceHashes).sort());
 assert.equal(res['sample-en.m4a'],m.fixtureSha256);assert.equal(res['main.js'],m.webBundleSha256);assert.equal(res['physical-binding.json'],m.generatedModuleManifestSha256);
 for(const f of ['index.html','cordova.js','cordova_plugins.js'])assert.equal(res[f],previous['physical-iphoneos-compile.json'].compiledResourceHashes[f]);
 for(const [c,kind] of [[i,'iphoneos'],[j,'iphonesimulator']]){
  keys(c,'sourceCommit,buildNumber,bundleId,kind,unsignedCompileVerified,physicalQualified,signingEligible,releaseReady,executableSha256,infoSha256,configSha256,compiledResourceHashes,generatedModuleManifestSha256');
  assert.deepEqual([c.sourceCommit,c.buildNumber,c.bundleId,c.kind,c.unsignedCompileVerified,c.physicalQualified,c.signingEligible,c.releaseReady,c.generatedModuleManifestSha256],[source,6,BUNDLE,kind,true,false,false,false,m.generatedModuleManifestSha256]);
  for(const k of ['executableSha256','infoSha256','configSha256'])hex(c[k]);
  assert.deepEqual(c.compiledResourceHashes,res);
 }
 assert.equal(i.configSha256,j.configSha256);
 assert.notEqual(i.executableSha256,j.executableSha256);
 assert.deepEqual(r,{sourceCommit:source,buildNumber:6,simulator:true,status:'ALL_PHYSICAL_PHASES_REJECTED',physicalQualified:false,signingEligible:false,releaseReady:false});
 assert.equal(speech.length,2);
 assert.deepEqual(speech.map(x=>x.lang),['en','es']);
 for(const x of speech){keys(x,'lang,id,seconds,size,hash,timings');assert.ok(x.seconds>=389&&x.seconds<=391&&Number.isSafeInteger(x.size)&&x.size>0);assert.equal(x.hash,res['sample-'+x.lang+'.m4a']);assert.deepEqual(x.timings,{opening:352,seam:4.8,closing:25});}
 return s;
}
export function validateDelivery(s,d,source){
 validateSigned(s,source);
 keys(d,'status,sourceCommit,buildNumber,version,buildId,priorBuildIds,priorBuildsPreserved,candidateOnly,ipaSha256,fixtureSha256,audience,processingState,buildAudienceType,internalBuildState,individualTesters,appleUploads,appleAssignments,realProviderCalls,physicalQualification,releaseReady');
 assert.match(d.buildId,/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
 assert.ok(!PRIOR.includes(d.buildId));
 assert.deepEqual(d,{status:'FIXTURE_OWNER_ONLY_TESTFLIGHT_DELIVERED',sourceCommit:source,buildNumber:Number(BUILD),version:'1.0',buildId:d.buildId,priorBuildIds:[...PRIOR],priorBuildsPreserved:true,candidateOnly:true,ipaSha256:s.ipaSha256,fixtureSha256:s.manifest.fixtureSha256,audience:{appId:APP,bundleId:BUNDLE,groupId:GROUP,internalOnly:true,automaticDistribution:false,testerCount:1,testerIdSha256:'7d828f6c4e4ca59d4f73986811cfbca900e1412f08cc3199cf1ce9faace015fa'},processingState:'VALID',buildAudienceType:'INTERNAL_ONLY',internalBuildState:'IN_BETA_TESTING',individualTesters:0,appleUploads:1,appleAssignments:1,realProviderCalls:0,physicalQualification:false,releaseReady:false});
 return {signed:s,delivery:d};
}
