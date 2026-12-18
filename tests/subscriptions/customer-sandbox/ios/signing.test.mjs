import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const file = p => readFileSync(p,'utf8');
test('sign-only workflow cannot launch on a push or publish a build',()=>{
  const block = file('codemagic.yaml').split('\n  solapath-customer-sandbox-sign-only:\n')[1].split(/\n  [^ ]/)[0];
  assert.match(block,/max_build_duration: 15\n/);
  assert.match(block,/bundle_identifier: com\.rfgforge\.solapath\n/);
  assert.match(block,/script: bash tests\/subscriptions\/customer-sandbox\/ios\/sign.sh\n/);
  assert.doesNotMatch(block,/triggering:|publishing:|submit_to|email:|webhook:|groups:|scripts\/allocate-ios/);
  const script = file(new URL('./sign.sh', import.meta.url));
  assert.match(script,/"testFlightInternalTestingOnly":true,"destination":"export"/);
  assert.match(script,/test "\$REVIEWED_COMMIT" = "\$CM_COMMIT"/);
  // Exclude only the literal branch assertion and offline test path from the command scan.
  const commands=script.replace('test "$CM_BRANCH" = codex/customer-361-owner-recovery','').replace('"$dir/../delivery/delivery.test.mjs"','');
  assert.doesNotMatch(commands,/publish|upload|distribute|deliver|curl|app-store-connect /);
  const api = file(new URL('./audience.mjs', import.meta.url));
  assert.match(api,/method: 'GET', redirect: 'error'/);
  assert.doesNotMatch(api,/POST|PUT|PATCH|DELETE/);
});

test('361 requires explicit reviewed input, local signing and a single owner submission',()=>{
  const block=file('codemagic.yaml').split('\n  solapath-361-owner-recovery:\n')[1].split(/\n  [^ ]/)[0];
  assert.match(block,/max_build_duration: 25\n/);
  assert.match(block,/REVIEWED_COMMIT: \$\{\{ inputs.reviewed_commit \}\}/);
  assert.match(block,/script: bash tests\/subscriptions\/customer-sandbox\/ios\/sign.sh[\s\S]*node tests\/subscriptions\/customer-sandbox\/delivery\/upload.mjs/);
  assert.equal(block.match(/upload\.mjs/g).length,1);
  assert.doesNotMatch(block,/triggering:|publishing:|submit_to|email:|webhook:|groups:|\.ipa/);
});
