import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { makeToken } from '../../scripts/staging-apple-api-auth.mjs';

const appleApp = '6803636196';
const bundle = 'com.rfgforge.solapath';
const automaticGroup = '8a246656-117e-4b00-bd60-650619a6197b';
const diagnosticsGroup = '4ad67f80-6fc3-42b7-880a-98acca612d80';
const appPath = `/v1/apps/${appleApp}`;
const groupsPath = `${appPath}/betaGroups?limit=200`;
const testersPath = `/v1/betaGroups/${automaticGroup}/betaTesters?limit=200`;
const snapshotPath = 'out/storekit-delivery/audience.json';

async function get(path) {
  assert.ok([appPath, groupsPath, testersPath].includes(path), 'Unexpected Apple API read');
  const response = await fetch('https://api.appstoreconnect.apple.com' + path, {
    method: 'GET', redirect: 'error', signal: AbortSignal.timeout(30_000),
    headers: { Authorization: 'Bearer ' + makeToken(process.env) },
  });
  if (!response.ok) throw new Error(`Apple inventory unavailable (${response.status})`);
  const body = await response.json();
  assert.ok(!body.links?.next, 'Incomplete Apple inventory');
  return body.data;
}

async function inventory() {
  const [app, groups, testers] = await Promise.all([get(appPath), get(groupsPath), get(testersPath)]);
  assert.ok(app?.id === appleApp && app.type === 'apps' && app.attributes?.bundleId === bundle &&
    app.attributes.name === 'SOLAPATH', 'Unexpected app identity');
  assert.equal(groups.length, 2, 'Unexpected internal or external group inventory');
  for (const [id, name, automatic] of [
    [automaticGroup, 'SOLAPATH Internal', true], [diagnosticsGroup, 'SOLAPATH StoreKit Diagnostics', false],
  ]) {
    const group = groups.find(row => row.type === 'betaGroups' && row.id === id)?.attributes;
    assert.ok(group?.name === name && group.isInternalGroup === true && group.hasAccessToAllBuilds === automatic &&
      (group.publicLinkEnabled === false || group.publicLinkEnabled == null), 'Unexpected TestFlight distribution scope');
  }
  const testerIds = testers.map(row => {
    assert.ok(row.type === 'betaTesters' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(row.id),
      'Unexpected tester ID');
    return row.id;
  }).sort();
  assert.equal(new Set(testerIds).size, 2, 'Unexpected internal tester count');
  assert.equal(testerIds.length, 2, 'Unexpected internal tester count');
  return { appleApp, bundle, automaticGroup, testerCount: 2,
    testerFingerprint: createHash('sha256').update(JSON.stringify(testerIds)).digest('hex') };
}

async function run() {
  const mode = process.argv[2];
  assert.ok(process.argv.length === 3 && ['preflight', 'before-upload'].includes(mode));
  const current = await inventory();
  if (mode === 'preflight') {
    mkdirSync('out/storekit-delivery', { recursive: true });
    writeFileSync(snapshotPath, JSON.stringify(current) + '\n', { flag: 'wx' });
  } else {
    assert.deepEqual(current, JSON.parse(readFileSync(snapshotPath, 'utf8')), 'TestFlight audience changed');
  }
  console.log(JSON.stringify({ stage: mode, ...current }));
}

run().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message : 'Unable to verify TestFlight audience');
  process.exitCode = 1;
});
