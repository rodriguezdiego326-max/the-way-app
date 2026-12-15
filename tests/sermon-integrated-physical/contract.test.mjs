import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync as read} from 'node:fs';
import {createHash} from 'node:crypto';
import {physicalProbe} from './transform.mjs';
const here=new URL('./',import.meta.url);
const root=new URL('../../',here);
const content=name=>read(new URL(name,here),'utf8');
const base=read(new URL('tests/sermon-screen-device/Probe.swift',root),'utf8');
const helper=content('PhysicalProof.swift');
const commit='1234567890ab'+'1'.repeat(28);
const rendered=physicalProbe(base,helper,commit,6);
test('physical generated probe uses distinct folder and exact source/build',()=>{
 assert.doesNotMatch(rendered,/\/\*SOURCE|\/\*BUILD|ScreenCheckEvidence/);
 assert.match(rendered,/PhysicalEvidence-1234567890ab/);
 assert.match(rendered,/SermonAudioExports-1234567890ab/);
 assert.match(rendered,/sourceCommit.*1234567890ab/);
 assert.match(rendered,/buildNumber.*6/);
});
test('old strict marker/result reject and physical path has simulator refusal',()=>{
 assert.match(rendered,/case "ready": throw URLError\(\.unsupportedURL\)/);
 assert.match(rendered,/if call.getString\("report"\) != nil \{ throw URLError/);
 assert.doesNotMatch(rendered,/\["PASS", "STOPPED"\]/);
 assert.match(rendered,/#if !targetEnvironment\(simulator\)\n        let documents/);
 assert.match(rendered,/#if targetEnvironment\(simulator\)\n        if name == "simulatorBoundary"/);
 assert.match(rendered,/call.reject\("Physical device required","physical_fixture"\)/);
});
test('native gate observes lock and fresh descriptor denial, not inferred metadata',()=>{
 assert.match(helper,/!UIApplication.shared.isProtectedDataAvailable/);
 assert.match(helper,/Darwin.open\(output.path, O_RDONLY \| O_NOFOLLOW\)/);
 assert.match(helper,/Darwin.read\(fd,&byte,1\)/);
 assert.match(helper,/denial == EACCES \|\| denial == EPERM/);
 assert.match(helper,/guard !lockProof.isEmpty else \{ return \}/);
 assert.match(helper,/Lock observation timed out/);
 assert.match(helper,/try verifyCopy\(original\)/);
});
test('local UIKit verifier is explicitly selected, cannot present external activity',()=>{
 assert.match(helper,/PhysicalLocalActivity: UIActivity/);
 assert.match(helper,/let items: \[Any\] = \[output\]/);
 assert.match(helper,/verifier.perform\(\)/);
 assert.match(helper,/verifier.completed && verifier.observedHash == expected/);
 assert.doesNotMatch(helper,/UIActivityViewController\s*\(|UIApplication.shared.open\(|UIDocumentInteractionController\s*\(/);
});
test('protected marker and readback require distinct actual process and exact digest',()=>{
 assert.match(helper,/\.withoutOverwriting,\.completeFileProtection/);
 assert.match(helper,/try metadata\(marker\)/);
 assert.match(helper,/try metadata\(hashMarker\)/);
 assert.match(helper,/saved == hash\(bytes\)/);
 assert.match(helper,/oldPid != Int\(ProcessInfo.processInfo.processIdentifier\)/);
 assert.match(helper,/oldNonce != ScreenRestartFixture.processNonce/);
 assert.match(helper,/NSFileReadNoSuchFileError,NSFileNoSuchFileError/);
});
test('physical screen driver retains all exact existing recovery assertions',()=>{
 const old=read(new URL('tests/sermon-screen-device/restart.mjs',root),'utf8');
 const current=content('restart.mjs');
 const calls=s=>s.split('\n').filter(line=>line.trim().startsWith('assert.'));
 // Single additional assertion path (the prior ready call was replaced with
 // native persisted physical proof). Existing assertions remain byte-for-byte.
 assert.deepEqual(calls(current),calls(old));
 assert.match(current,/await beforeReady\(\);\n    await realNative.probe\(\{physicalPhase:'persistReady'\}\)/);
 assert.match(current,/await realNative.probe\(\{restartPhase:'audioExportAbsent'\}\)/);
});
test('fixture entry explicitly stages owner actions and refuses simulator result',()=>{
 const main=content('main.mjs');
 assert.match(main,/await waitForTap\('Begin lock check'/);
 assert.match(main,/await waitForTap\('Verify generated copy locally'/);
 assert.match(main,/Force-close only this fixture/);
 assert.match(main,/await native\('reopen'\)/);
 assert.match(main,/await runCases\(/);
 assert.match(main,/const record=\{\.\.\.base,status:'STOPPED'/);
 assert.match(main,/if\(result.simulator!==false\)/);
 assert.match(main,/ALL_PHYSICAL_PHASES_REJECTED/);
 assert.match(main,/window.fetch=blocked;window.XMLHttpRequest=blocked/);
 assert.match(content('index.html'),/connect-src 'none'/);
});
test('only unsigned workflow; no signing, upload of binary, or strict result',()=>{
 const script=content('check.sh');
 assert.equal((script.match(/CODE_SIGNING_ALLOWED=NO/g)||[]).length,2);
 assert.doesNotMatch(script,/\barchive\b|exportArchive|\.ipa|altool|notarytool/);
 assert.match(script,/org.solapath.fixture.audioprotection/);
 assert.match(script,/PhysicalSimulatorBlocked/);
 assert.match(content('prepare.mjs'),/NOT_STRICT_QUALIFICATION/);
 assert.match(content('prepare.mjs'),/333a7bae45eaa88fbddfa68d0e9d6f0f6bc2fa889f748d0b666aa51d314f04fd/);
});
