// Compare only the listed app sources. This cannot approve a release or update qualification.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const read = path => readFileSync(new URL('../../../'+path,import.meta.url));
const inventory = JSON.parse(read('tests/subscriptions/release-host/offline-source-review.json'));
const metadata = name => JSON.parse(read('tests/subscriptions/staging-export/'+name+'.json'));
const combine = groups => Object.assign({}, ...groups.map(row => row.sourceIdentity));
const retained = {
  v4:combine(Object.values(metadata('v4-reviewed-evidence').groups)),
  v5:metadata('v5-reviewed-evidence').sourceIdentity,
  deviceStoreReview:combine(metadata('nonrelational-review-v5').stores)
};
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const paths = [
  "src/components/family/FamilySubscriptionSeats.tsx",
  "src/hooks/useAiConsentGate.tsx",
  "src/lib/customerAppleSubscriptions.ts",
  "src/lib/dataExport.ts",
  "src/lib/dataExportBilling.ts",
  "src/lib/dataExportCleanup.ts",
  "src/lib/dataExportFile.ts",
  "src/lib/dataExportSanitizer.ts",
  "src/lib/deviceSermonExport.ts",
  "src/lib/intelligenceService.ts",
  "src/lib/ownedAskHistory.ts",
  "src/lib/reflectionEngine.ts",
  "src/lib/sameLogin.ts",
  "src/lib/todayCopy.ts",
  "src/lib/todayOwnership.ts",
  "src/lib/todayStorage.ts",
  "src/lib/types.ts",
  "src/screens/AskScreen.tsx",
  "src/screens/MembershipScreen.tsx",
  "src/screens/PrivacyCenterScreen.tsx",
  "src/screens/TodayScreen.tsx"
];
function compare(inputs,source){
  assert.equal(inputs.releaseApproved,false);
  assert.equal(inputs.baseCommit,'a10a0d4a27b9153ca21aebc35e158e438a3deaa5');
  assert.deepEqual(Object.keys(inputs.appSources).sort(),paths);
  for(const path of paths){
    const {baseSha256,candidateSha256,retainedReferences} = inputs.appSources[path];
    if(['src/lib/sameLogin.ts','src/lib/todayOwnership.ts','src/lib/todayStorage.ts'].includes(path))assert.equal(baseSha256,null);
    else assert.match(baseSha256,/^[a-f0-9]{64}$/);
    assert.equal(digest(source(path)),candidateSha256,path);
    assert.notEqual(baseSha256,candidateSha256);
    const references={};
    for(const [name,group] of Object.entries(retained)){
      if(!Object.hasOwn(group,path))continue;
      assert.notEqual(group[path],candidateSha256,'Historical qualification must be reviewed separately');
      references[name]=group[path]===baseSha256?'matchedBase':'alreadyDifferent';
    }
    assert.deepEqual(retainedReferences,references,path);
  }
}
test('current app changes and historical review differences agree',()=>compare(inventory,read));
test('a missing login helper, stale client or omitted source invalidates this comparison',()=>{
  const missing=structuredClone(inventory);
  delete missing.appSources['src/lib/sameLogin.ts'];
  assert.throws(()=>compare(missing,read));
  for(const path of paths)
    assert.throws(()=>compare(inventory,p=>p===path?Buffer.from('changed'):read(p)));
});
test('an offline comparison cannot substitute signed approval or remove prior review discrepancies',()=>{
  assert.throws(()=>compare({...inventory,releaseApproved:true},read));
  const changed=structuredClone(inventory);
  changed.appSources['src/screens/PrivacyCenterScreen.tsx'].retainedReferences.v5='matchedBase';
  assert.throws(()=>compare(changed,read));
});