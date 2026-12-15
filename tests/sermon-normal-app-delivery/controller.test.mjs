import assert from 'node:assert/strict';
import test from 'node:test';
import { checkReceipts } from './controller.mjs';
import { APP, BUNDLE, GROUP, OWNER_HASH, PRIOR } from './owner.mjs';

const source = 'a'.repeat(40);
const signed = { status: 'NORMAL_RECOVERY_SIGNED_INTERNAL_ONLY', sourceCommit: source, bundleId: BUNDLE,
  buildNumber: 342, version: '0.3.1', teamId: '7WQC9DJXPS', signedInternalOnly: true, signedResourcesMatchUnsigned: true,
  physicalQualified: false, providerCalls: 0, releaseReady: false, ipaSha256: 'a'.repeat(64),
  signedExecutableSha256: 'b'.repeat(64), simulatorReceiptSha256: 'c'.repeat(64) };
const delivery = { status: 'NORMAL_RECOVERY_OWNER_TESTFLIGHT_AVAILABLE', sourceCommit: source, buildNumber: 342,
  version: '0.3.1', ipaSha256: signed.ipaSha256, priorBuildId: PRIOR, buildId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  processingState: 'VALID', buildAudienceType: 'INTERNAL_ONLY', internalBuildState: 'IN_BETA_TESTING',
  individualTesters: 0, uploads: 1, assignments: 1, providerCalls: 0, physicalQualified: false, releaseReady: false,
  audience: { appId: APP, bundleId: BUNDLE, groupId: GROUP, testerIdSha256: OWNER_HASH, testerCount: 1,
    internalOnly: true, automaticDistribution: false } };

test('signed receipt and delivery agree on source, IPA, number and owner audience', () => {
  assert.deepEqual(checkReceipts(signed, delivery, source), { signed, delivery });
  assert.throws(() => checkReceipts(signed, delivery, 'b'.repeat(40)), /wrong_signing/);
  assert.throws(() => checkReceipts(signed, { ...delivery, ipaSha256: 'd'.repeat(64) }, source), /wrong_delivery/);
  assert.throws(() => checkReceipts(signed, { ...delivery, internalBuildState: 'READY_FOR_BETA_TESTING' }, source), /wrong_delivery/);
  assert.throws(() => checkReceipts(signed, { ...delivery, audience: { ...delivery.audience, testerCount: 2 } }, source));
});
