import {readFileSync as read,writeFileSync as write,copyFileSync as copy} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {bundle} from './bundle.mjs';
import {physicalProbe} from './transform.mjs';
const source=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
// This workflow produces only a device compile candidate; actual signing/build
// number allocation is intentionally absent. 6 is an unsigned placeholder.
const number=6;
assert.equal(process.env.GITHUB_REF,'refs/heads/codex/a17-integrated-physical-fixture');
assert.equal(process.env.GITHUB_SHA,source);
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.ok(!process.env.CM_BUILD_DIR && !process.env.EXPECTED_BUILD_NUMBER);
const dir='out/recorder-ios/',src=dir+'node_modules/sermon-recorder/ios/Sources/SermonRecorderPlugin/';
const here='tests/sermon-integrated-physical/';
const hash=file=>createHash('sha256').update(read(file)).digest('hex');
const old=JSON.parse(read(dir+'screen-check.json','utf8'));
const cache='plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/OriginalAudioExportCache.swift';
assert.equal(hash(cache),'333a7bae45eaa88fbddfa68d0e9d6f0f6bc2fa889f748d0b666aa51d314f04fd');
assert.equal(hash(src+'OriginalAudioExportCache.swift'),hash(cache));
const base=read('tests/sermon-screen-device/Probe.swift','utf8');
const generated=physicalProbe(base,read(here+'PhysicalProof.swift','utf8'),source,number);
write(src+'Probe.swift',generated);
const record=await bundle(dir+'www',source,number);
assert.deepEqual(record.shippingModuleHashes,old.shippingModuleHashes);
record.sourceCommit=source;record.buildNumber=number;record.bundleId='org.solapath.fixture.audioprotection';
record.nativeSourceHashes=Object.fromEntries(Object.keys(old.nativeSourceHashes).map(file=>[file,hash(src+file)]));
for(const [file,digest] of Object.entries(old.nativeSourceHashes))if(file!=='Probe.swift')assert.equal(record.nativeSourceHashes[file],digest,file);
const proven=JSON.parse(read('tests/subscriptions/evidence/A17-COMBINED-DURABLE-RECOVERY-PASS-2026-12-15.json'));
const expectedScreenCases=proven.actualReceipt.passedCases;
assert.equal(expectedScreenCases.length,18);assert.equal(new Set(expectedScreenCases).size,18);
const binding={sourceCommit:source,buildNumber:number,bundleId:record.bundleId,cacheSha256:hash(cache),
 fixtureSha256:hash(dir+'www/sample-en.m4a'),shippingModuleHashes:record.shippingModuleHashes,nativeSourceHashes:record.nativeSourceHashes,expectedScreenCases};
write(dir+'www/physical-binding.json',JSON.stringify(binding,null,2)+'\n');
record.generatedModuleManifestSha256=hash(dir+'www/physical-binding.json');
record.fixtureSha256=binding.fixtureSha256;
record.webBundleSha256=hash(dir+'www/main.js');
record.harnessHashes=Object.fromEntries(['prepare.mjs','bundle.mjs','transform.mjs','PhysicalProof.swift','restart.mjs','main.mjs','index.html','receipt.mjs','receipt.test.mjs','contract.test.mjs','check.sh','package.py'].map(file=>[file,hash(here+file)]));
write(dir+'physical-manifest.json',JSON.stringify(record,null,2)+'\n');
for(const name of ['main.js','screen.css','index.html','physical-binding.json'])copy(dir+'www/'+name,dir+'ios/App/App/public/'+name);
// Explicitly forbid use of this generated target as the original strict receipt.
write(dir+'screen-check.json',JSON.stringify({status:'NOT_STRICT_QUALIFICATION',qualificationScope:'INTEGRATED_GENERATED_PHYSICAL_FIXTURE',signingEligible:false,sourceCommit:source}));
