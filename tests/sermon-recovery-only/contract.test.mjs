import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
test('recovery-only runner is branch-pinned and unsigned; strict gate unchanged',()=>{
 for(const name of ['prepare.mjs','check.sh'])assert.match(read(name),/refs\/heads\/codex\/a17-combined-recovery-qualification/);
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

test('combined recovery adds exact account erasure, owner-bound explicit adoption and refuses protection shortcuts',()=>{
 const strict=read('../sermon-screen-device/restart.mjs'),recovery=read('restart.mjs');
 for(const key of ['accountErasureJournalSurvived','accountErasureExact']){
  assert.match(strict,new RegExp(key+':true'));
  assert.match(recovery,new RegExp(key+':true'));
  assert.ok(read('check.sh').includes("'"+key+"'"));
  assert.ok(read('../sermon-screen-device/package.py').includes("get('"+key+"') is True"));
 }
 for(const step of ['await store.stageSermonAccountErasure(accountOwner,true)',"await realNative.probe({restartPhase:'verifyAccountIntact'})","await realNative.probe({restartPhase:'verifyAccountErased'})",'await recoverSelectedSermonCapture(owner,ids[0],async()=>true)','await recoverSelectedSermonCapture(peer,ids[2],async()=>true)']){
  assert.ok(strict.includes(step),step);assert.ok(recovery.includes(step),step);
 }
 const modules=s=>s.match(/export const required=(\[[^\n]+\]);/)[1];
 assert.equal(modules(read('bundle.mjs')),modules(read('../sermon-screen-device/bundle.mjs')));
 assert.match(read('check.sh'),/'audioExportDirectoryTypeAndExcluded'\]\),proof/);
 assert.equal(recovery.match(/await verifyExportRefusal\(/g).length,2);
 assert.doesNotMatch(recovery,/await realNative.prepareOriginalAudioExport/);
});
