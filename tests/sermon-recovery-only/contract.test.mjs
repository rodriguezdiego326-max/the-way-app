import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
test('recovery-only runner is branch-pinned and unsigned; strict gate unchanged',()=>{
 for(const name of ['prepare.mjs','check.sh'])assert.match(read(name),/refs\/heads\/codex\/a17-recovery-only-simulator/);
 assert.match(read('check.sh'),/CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO/);
 assert.match(read('prepare.mjs'),/#if !targetEnvironment\(simulator\)/);
 assert.match(read('../sermon-screen-device/Probe.swift'),/\["PASS", "STOPPED"\]/);
 assert.doesNotMatch(read('../sermon-screen-device/Probe.swift'),/RECOVERY_ONLY_PASS/);
 assert.match(read('check.sh'),/test ! -e simulator-result.json/);
});
test('separate status, manifest and evidence paths cannot substitute for strict export qualification',()=>{
 assert.match(read('main.mjs'),/status='RECOVERY_ONLY_PASS'/);
 for(const key of ['exportProtectionQualified','signingEligible','releaseReady'])assert.match(read('main.mjs'),new RegExp(key+':false'));
 assert.match(read('prepare.mjs'),/NOT_STRICT_QUALIFICATION/);
 assert.match(read('prepare.mjs'),/RecoveryOnlyEvidence/);
 for(const key of ['audioExportCopyAndSweep','audioExportProtectionVerified','audioExportDualReadbackVerified','audioExportDirectoryProtectionClaimed'])assert.match(read('restart.mjs'),new RegExp(key+':false'));
});
