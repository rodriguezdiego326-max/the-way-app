import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read = path => readFileSync(new URL('../../'+path, import.meta.url),'utf8');
const cache=read('plugins/sermon-recorder/ios/Sources/SermonRecorderPlugin/OriginalAudioExportCache.swift');
const prepare=read('tests/sermon-screen-device/prepare.mjs');
const probe=read('tests/sermon-screen-device/Probe.swift');
const restart=read('tests/sermon-screen-device/restart.mjs');
const check=read('tests/sermon-screen-device/check.sh');
const packaging=read('tests/sermon-screen-device/package.py');
test('shipping cache is exact Build 5 physically tested candidate, not a simulator override',()=>{
  assert.equal(createHash('sha256').update(cache).digest('hex'),'333a7bae45eaa88fbddfa68d0e9d6f0f6bc2fa889f748d0b666aa51d314f04fd');
  assert.match(prepare,/copy\('plugins\/sermon-recorder\/ios\/Sources\/SermonRecorderPlugin\/OriginalAudioExportCache\.swift',src\+'OriginalAudioExportCache\.swift'\)/);
  assert.doesNotMatch(prepare,/audioCache\s*=|fixtureStage\s*=/);
});
test('exclusive protected seed and both complete readbacks precede any sensitive write',()=>{
  const body=cache.slice(cache.indexOf('func prepare(source:'));
  const order=['Data([0]).write(to: output, options: [.withoutOverwriting, .completeFileProtection])','Self.verifyFileCompleteProtection(output)','excludeFromBackup(output)','Self.verifyFileAndExclusion(output)','FileHandle(forReadingFrom: source)','FileHandle(forWritingTo: output)','writer.truncate(atOffset: 0)','writer.write(contentsOf: bytes)','writer.synchronize()','Self.verifyFileAndExclusion(output)','result[.systemFileNumber] as? NSNumber == outputInode'];
  let index=0;
  for(const step of order){ const next=body.indexOf(step,index);assert.ok(next>=index,step); index=next+step.length; }
  assert.match(cache,/isCompleteProtection\(legacy\) && urlComplete == true/);
  assert.match(cache,/guard exclusion == true/);
});
test('relaunch and packaging gates require both file readbacks and no directory-protection claim',()=>{
  assert.match(probe,/fileValues\.fileProtection == \.complete/);
  assert.match(probe,/folderValues\.isExcludedFromBackup == true/);
  assert.match(probe,/"directoryProtectionClaimed": false/);
  assert.match(restart,/assert\.equal\(audioProtection\.completeURLValue,true\)/);
  assert.match(restart,/assert\.equal\(audioProtection\.directoryProtectionClaimed,false\)/);
  assert.match(check,/assert proof\['audioExportDirectoryProtectionClaimed'\] is False/);
  assert.match(packaging,/proof\.get\('audioExportDualReadbackVerified'\) is True/);
  assert.match(packaging,/proof\.get\('audioExportDirectoryProtectionClaimed'\) is False/);
});
