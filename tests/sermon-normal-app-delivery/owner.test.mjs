import assert from 'node:assert/strict';
import test from 'node:test';
import { APP, BUNDLE, GROUP, PRIOR, checkAudience, checkPrior, guardRequest } from './owner.mjs';

const current = { id: PRIOR, type: 'builds', attributes: { version: '342', processingState: 'VALID', buildAudienceType: 'INTERNAL_ONLY' } };
const candidate = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', type: 'builds', attributes: { version: '343' } };
const path = `/v1/betaGroups/${GROUP}/relationships/builds`;

test('existing build 342 is preserved and build 343 must be absent before upload', () => {
  assert.deepEqual(checkPrior([current], [current]), { builds: [PRIOR], assigned: [PRIOR] });
  assert.throws(() => checkPrior([current, candidate], [current]), /not_fresh/);
  assert.throws(() => checkPrior([current], []), /prior_build/);
  assert.throws(() => checkPrior([current, current], [current]), /duplicate/);
});

test('Apple inventory requests are read-only and cannot assign the uploaded build', () => {
  guardRequest('GET', path + '?limit=200');
  assert.throws(() => guardRequest('GET', path));
  assert.throws(() => guardRequest('POST', path, { data: [{id: candidate.id, type: 'builds'}] }));
  assert.throws(() => guardRequest('DELETE', path));
});

test('app identity and audience expansion both fail closed', () => {
  const app = { id: APP, type: 'apps', attributes: { name: 'SOLAPATH Staging', bundleId: BUNDLE } };
  const group = { id: GROUP, type: 'betaGroups', attributes: {
    name: 'SOLAPATH Staging - Owner', isInternalGroup: true, hasAccessToAllBuilds: false,
  } };
  assert.throws(() => checkAudience(app, [{ ...group, attributes: { ...group.attributes, hasAccessToAllBuilds: true } }], []), /wrong_owner_scope/);
  assert.throws(() => checkAudience(app, [group], [{ id: candidate.id, type: 'betaTesters' }]), /wrong_owner_tester/);
  assert.throws(() => checkAudience({ ...app, id: 'wrong' }, [group], []), /wrong_staging_app/);
});
