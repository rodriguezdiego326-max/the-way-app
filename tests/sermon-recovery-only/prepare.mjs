// This script is invoked only after unsigned simulator package preparation.
// It creates a distinct, simulator-only fixture and cannot produce strict PASS.
import {readFileSync as read,writeFileSync as write,copyFileSync as copy} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {bundle} from './bundle.mjs';
const source=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
assert.equal(process.env.GITHUB_REF,'refs/heads/codex/a17-combined-recovery-qualification');
assert.equal(process.env.GITHUB_SHA,source);
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.ok(!process.env.CM_BUILD_DIR && !process.env.EXPECTED_BUILD_NUMBER);
const dir='out/recorder-ios/',src=dir+'node_modules/sermon-recorder/ios/Sources/SermonRecorderPlugin/';
const hash=file=>createHash('sha256').update(read(file)).digest('hex');
const old=JSON.parse(read(dir+'screen-check.json','utf8'));
const shipping='plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/OriginalAudioExportCache.swift';
assert.equal(hash(shipping),'333a7bae45eaa88fbddfa68d0e9d6f0f6bc2fa889f748d0b666aa51d314f04fd');
assert.equal(hash(src+'OriginalAudioExportCache.swift'),hash(shipping));
let probe=read(src+'Probe.swift','utf8');
const replace=(s,needle,value)=>{assert.equal(s.split(needle).length,2,needle);return s.replace(needle,()=>value)};
assert.equal(probe.split('ScreenCheckEvidence').length,3);
probe=probe.replaceAll('ScreenCheckEvidence','RecoveryOnlyEvidence');
probe=replace(probe,'["PASS", "STOPPED"].contains(object["status"] as? String ?? "")','object["qualificationScope"] as? String == "SIMULATOR_RECOVERY_ONLY", object["signingEligible"] as? Bool == false, object["exportProtectionQualified"] as? Bool == false, object["releaseReady"] as? Bool == false, ["RECOVERY_ONLY_PASS", "STOPPED"].contains(object["status"] as? String ?? "")');
probe=replace(probe,'folder.appendingPathComponent("result.json")','folder.appendingPathComponent("recovery-only-result.json")');
probe='#if !targetEnvironment(simulator)\n#error("Recovery-only evidence fixture cannot compile for a physical device")\n#endif\n'+probe;
write(src+'Probe.swift',probe);
const record=await bundle(dir+'www',source,339);
assert.deepEqual(record.shippingModuleHashes,old.shippingModuleHashes);
record.sourceCommit=source;record.buildNumber=339;record.nativeSourceHashes=Object.fromEntries(Object.keys(old.nativeSourceHashes).map(file=>[file,hash(src+file)]));
for(const [file,digest] of Object.entries(old.nativeSourceHashes))if(file!=='Probe.swift')assert.equal(record.nativeSourceHashes[file],digest,file);
record.webBundleSha256=hash(dir+'www/main.js');record.recoveryHarnessHashes=Object.fromEntries(['prepare.mjs','bundle.mjs','main.mjs','restart.mjs','refusal.mjs','check.sh'].map(file=>[file,hash('tests/sermon-recovery-only/'+file)]));
write(dir+'recovery-only-manifest.json',JSON.stringify(record,null,2));
for(const name of ['main.js','screen.css','index.html'])copy(dir+'www/'+name,dir+'ios/App/App/public/'+name);
// Strict manifest cannot be mistaken for the separately generated fixture.
write(dir+'screen-check.json',JSON.stringify({status:'NOT_STRICT_QUALIFICATION',qualificationScope:'SIMULATOR_RECOVERY_ONLY',signingEligible:false,sourceCommit:source}));
