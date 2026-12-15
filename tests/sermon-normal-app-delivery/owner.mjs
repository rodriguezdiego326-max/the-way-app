import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeToken } from '../../scripts/staging-apple-api-auth.mjs';

export const APP = '6845691284';
export const GROUP = '2f3e2ef0-55a6-44d1-a590-dad6a6f1cec7';
export const BUNDLE = 'com.rfgforge.solapath.staging';
export const BRANCH = 'codex/a17-normal-app-recovery-file-sign';
export const BUILD = 342;
export const PRIOR = '3d06a44f-942f-4dbc-a5a1-a1c3789307f6';
export const OWNER_HASH = '5d9793f39ab3d4eb8a8950ec459027f291812ec421b651fb7db708c1a6feecad';
const GROUP_NAME = 'SOLAPATH Staging - Owner';
const VERSION = '0.3.1';
const dir = 'out/normal-app-delivery';
const appPath = `/v1/apps/${APP}`;
const buildList = `/v1/builds?filter[app]=${APP}&limit=200`;
const groupPath = `/v1/betaGroups/${GROUP}`;
const groupBuilds = groupPath + '/relationships/builds';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const require = (ok, reason) => { if (!ok) throw Error(reason); };
const digest = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const groupList = `${appPath}/betaGroups?limit=200`;
const testersList = `${groupPath}/betaTesters?limit=200`;
const assignedList = `${groupBuilds}?limit=200`;

export function checkAudience(app, groups, testers) {
  require(app?.id === APP && app.type === 'apps' && app.attributes?.bundleId === BUNDLE &&
    app.attributes.name === 'SOLAPATH Staging', 'wrong_staging_app');
  require(groups.length === 1 && groups[0].id === GROUP && groups[0].type === 'betaGroups', 'wrong_owner_group');
  const group = groups[0].attributes;
  require(group?.name === GROUP_NAME && group.isInternalGroup === true && group.hasAccessToAllBuilds === false &&
    (group.publicLinkEnabled === false || group.publicLinkEnabled == null), 'wrong_owner_scope');
  require(testers.length === 1 && testers[0].type === 'betaTesters' && uuid(testers[0].id) &&
    sha(testers[0].id) === OWNER_HASH, 'wrong_owner_tester');
  return { appId: APP, bundleId: BUNDLE, groupId: GROUP, testerIdSha256: OWNER_HASH, testerCount: 1,
    internalOnly: true, automaticDistribution: false };
}

const ids = rows => {
  require(rows.every(row => row.type === 'builds' && uuid(row.id)), 'invalid_builds');
  const sorted = rows.map(row => row.id).sort();
  require(new Set(sorted).size === sorted.length, 'duplicate_builds');
  return sorted;
};
export function checkPrior(builds, assigned, newId) {
  require(builds.every(row => /^[1-9][0-9]*$/.test(row.attributes?.version)), 'invalid_build_numbers');
  const prior = builds.find(row => row.id === PRIOR);
  require(prior?.attributes?.version === '341' && prior.attributes.processingState === 'VALID' &&
    prior.attributes.buildAudienceType === 'INTERNAL_ONLY' && assigned.some(row => row.id === PRIOR), 'prior_build_changed');
  const newBuilds = builds.filter(row => Number(row.attributes.version) >= BUILD);
  require(newId ? newBuilds.length === 1 && newBuilds[0].id === newId && newBuilds[0].attributes.version === String(BUILD) :
    newBuilds.length === 0, 'build_number_not_fresh');
  return { builds: ids(builds), assigned: ids(assigned) };
}

export function guardRequest(method, path, body, target) {
  if (method === 'GET') {
    const details = uuid(target) ? ['', '/app', '/preReleaseVersion', '/individualTesters?limit=200', '/buildBetaDetail']
      .map(s => `/v1/builds/${target}` + s) : [];
    require(body === undefined && [appPath, groupList, testersList, assignedList, buildList, ...details].includes(path), 'unapproved_read');
    return;
  }
  require(method === 'POST' && path === groupBuilds && uuid(target) && target !== PRIOR, 'unapproved_assignment');
  assert.deepEqual(body, { data: [{ id: target, type: 'builds' }] });
}

function client() {
  async function request(method, path, body, target) {
    guardRequest(method, path, body, target);
    const response = await fetch('https://api.appstoreconnect.apple.com' + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { Authorization: 'Bearer ' + makeToken(process.env), 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    require(response.ok, 'apple_http_' + response.status);
    if (response.status === 204) return null;
    const text = await response.text();
    require(Buffer.byteLength(text) < 2 * 1024 * 1024, 'unexpected_apple_response');
    return JSON.parse(text);
  }
  return {
    request,
    one: async (path, target) => (await request('GET', path, undefined, target)).data,
    list: async (path, target) => {
      const result = await request('GET', path, undefined, target);
      require(Array.isArray(result.data) && !result.links?.next, 'incomplete_apple_inventory');
      return result.data;
    },
  };
}

async function inventory(c, newId) {
  const [app, groups, testers, builds, assigned] = await Promise.all([
    c.one(appPath), c.list(groupList), c.list(testersList), c.list(buildList), c.list(assignedList),
  ]);
  return { audience: checkAudience(app, groups, testers), ...checkPrior(builds, assigned, newId) };
}

async function checkBuild(c, id) {
  const root = `/v1/builds/${id}`;
  const [build, app, version, individual, detail] = await Promise.all([
    c.one(root, id), c.one(root + '/app', id), c.one(root + '/preReleaseVersion', id),
    c.list(root + '/individualTesters?limit=200', id), c.one(root + '/buildBetaDetail', id),
  ]);
  require(build?.id === id && build.type === 'builds' && build.attributes?.version === String(BUILD) &&
    build.attributes.processingState === 'VALID' && build.attributes.expired === false &&
    build.attributes.buildAudienceType === 'INTERNAL_ONLY' && build.attributes.usesNonExemptEncryption === false,
  'unexpected_build_record');
  require(app?.id === APP && app.attributes?.bundleId === BUNDLE && version?.attributes?.version === VERSION &&
    version.attributes.platform === 'IOS', 'unexpected_build_app');
  require(individual.length === 0 && detail?.attributes?.externalBuildState === 'NOT_APPLICABLE', 'unexpected_external_access');
  return detail.attributes.internalBuildState;
}

function save(name, receipt) {
  writeFileSync(`${dir}/${name}.json`, JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify(receipt));
}

async function run() {
  const [mode, ipa] = process.argv.slice(2);
  const source = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const env = process.env;
  require(env.CM_BRANCH === BRANCH && env.CM_COMMIT === source && env.NORMAL_RECOVERY_COMMIT === source &&
    env.CM_BUILD_DIR === resolve('.') && !env.CM_TAG && !env.CM_PULL_REQUEST_NUMBER && !env.GITHUB_ACTIONS, 'wrong_codemagic_context');
  const c = client();
  const current = await inventory(c);
  if (mode === 'preflight' && !ipa) {
    save('preflight', { status: 'NORMAL_RECOVERY_OWNER_PREFLIGHT', sourceCommit: source, buildNumber: BUILD, ...current });
    return;
  }
  require(mode === 'deliver' && ipa, 'wrong_mode');
  const prior = JSON.parse(readFileSync(`${dir}/preflight.json`, 'utf8'));
  assert.deepEqual(prior, { status: 'NORMAL_RECOVERY_OWNER_PREFLIGHT', sourceCommit: source, buildNumber: BUILD, ...current });
  const signed = JSON.parse(readFileSync(`${dir}/signed.json`, 'utf8'));
  require(signed.sourceCommit === source && signed.buildNumber === BUILD && signed.bundleId === BUNDLE &&
    signed.status === 'NORMAL_RECOVERY_SIGNED_INTERNAL_ONLY' && signed.signedInternalOnly === true &&
    signed.physicalQualified === false && signed.providerCalls === 0 && digest(signed.ipaSha256) &&
    signed.ipaSha256 === sha(readFileSync(ipa)), 'signed_archive_mismatch');
  save('progress', { status: 'UPLOAD_STARTED', sourceCommit: source, buildNumber: BUILD });
  try {
    execFileSync('app-store-connect', ['publish', '--path', ipa, '--enable-package-validation', '--altool-retries', '1', '--no-color'],
      { stdio: ['ignore', 'pipe', 'pipe'], timeout: 15 * 60 * 1000 });
  } catch { throw Error('upload_uncertain_read_only_inventory_required'); }
  save('progress', { status: 'UPLOAD_ACCEPTED', sourceCommit: source, buildNumber: BUILD });
  let id;
  for (let attempt = 0; attempt < 56; attempt++) {
    const builds = await c.list(buildList);
    const found = builds.filter(row => row.attributes?.version === String(BUILD));
    require(found.length <= 1 && (!id || id === found[0]?.id), 'ambiguous_processed_build');
    if (found.length) {
      require(uuid(found[0].id) && !['FAILED', 'INVALID'].includes(found[0].attributes.processingState), 'apple_processing_failed');
      id = found[0].id;
      if (found[0].attributes.processingState === 'VALID') break;
    }
    await sleep(15000);
  }
  require(id, 'apple_processing_pending');
  await checkBuild(c, id);
  const processingComplete = await inventory(c, id);
  const builds = [...prior.builds, id].sort();
  assert.deepEqual(processingComplete, { audience: prior.audience, builds, assigned: prior.assigned });
  await c.request('POST', groupBuilds, { data: [{ id, type: 'builds' }] }, id);
  let state;
  for (let attempt = 0; attempt < 25; attempt++) {
    state = await checkBuild(c, id);
    if (state === 'IN_BETA_TESTING') break;
    await sleep(10000);
  }
  require(state === 'IN_BETA_TESTING', 'owner_availability_pending');
  const after = await inventory(c, id);
  assert.deepEqual(after, { audience: prior.audience, builds, assigned: [...prior.assigned, id].sort() });
  save('delivery', { status: 'NORMAL_RECOVERY_OWNER_TESTFLIGHT_AVAILABLE', version: VERSION, buildNumber: BUILD,
    buildId: id, sourceCommit: source, ipaSha256: signed.ipaSha256, audience: prior.audience, priorBuildId: PRIOR,
    processingState: 'VALID', buildAudienceType: 'INTERNAL_ONLY', internalBuildState: state, individualTesters: 0,
    uploads: 1, assignments: 1, providerCalls: 0, physicalQualified: false, releaseReady: false });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) run().catch(error => {
  const reason = /^[a-z_]+(?:_\d{3})?$/.test(error.message) ? error.message : 'verification_failed';
  save('failure', { status: 'NORMAL_RECOVERY_DELIVERY_STOPPED', reason, sourceCommit: process.env.CM_COMMIT });
  process.exitCode = 1;
});
