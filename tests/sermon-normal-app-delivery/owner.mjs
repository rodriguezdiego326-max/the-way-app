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
export const BRANCH = 'codex/staging-family-checkout-receipt-recovery';
export const BUILD = 355;
export const PRIOR = '7d951001-2531-4d90-8e34-a8fdeec21ff5';
export const OWNER_HASH = '5d9793f39ab3d4eb8a8950ec459027f291812ec421b651fb7db708c1a6feecad';
const GROUP_NAME = 'SOLAPATH Staging - Owner';
const dir = 'out/normal-app-delivery';
const appPath = `/v1/apps/${APP}`;
const buildList = `/v1/builds?filter[app]=${APP}&limit=200`;
const groupPath = `/v1/betaGroups/${GROUP}`;
const groupBuilds = groupPath + '/relationships/builds';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
const require = (ok, reason) => { if (!ok) throw Error(reason); };
const digest = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const groupList = `${appPath}/betaGroups?limit=200`;
const testersList = `${groupPath}/betaTesters?limit=200`;
const assignedList = `${groupBuilds}?limit=200`;
const pendingUploads = appPath + '/buildUploads?' + new URLSearchParams({
  'filter[cfBundleVersion]': String(BUILD),
  'filter[cfBundleShortVersionString]': '0.3.1',
  'filter[platform]': 'IOS',
  limit: '10',
});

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
export function checkPrior(builds, assigned) {
  require(builds.every(row => /^[1-9][0-9]*$/.test(row.attributes?.version)), 'invalid_build_numbers');
  const prior = builds.find(row => row.id === PRIOR);
  require(prior?.attributes?.version === String(BUILD - 1) && prior.attributes.processingState === 'VALID' &&
    prior.attributes.buildAudienceType === 'INTERNAL_ONLY' && assigned.some(row => row.id === PRIOR), 'prior_build_changed');
  require(builds.every(row => Number(row.attributes.version) < BUILD), 'build_number_not_fresh');
  return { builds: ids(builds), assigned: ids(assigned) };
}

export function guardRequest(method, path, body) {
  require(method === 'GET' && body === undefined &&
    [appPath, groupList, testersList, assignedList, buildList, pendingUploads].includes(path), 'unapproved_apple_request');
}

function client() {
  async function read(path) {
    guardRequest('GET', path);
    const response = await fetch('https://api.appstoreconnect.apple.com' + path, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { Authorization: 'Bearer ' + makeToken(process.env) },
    });
    require(response.ok, 'apple_http_' + response.status);
    const text = await response.text();
    require(Buffer.byteLength(text) < 2 * 1024 * 1024, 'unexpected_apple_response');
    return JSON.parse(text);
  }
  return {
    one: async path => (await read(path)).data,
    list: async path => {
      const result = await read(path);
      require(Array.isArray(result.data) && !result.links?.next, 'incomplete_apple_inventory');
      return result.data;
    },
  };
}

async function inventory(c) {
  const [app, groups, testers, builds, assigned, uploads] = await Promise.all([
    c.one(appPath), c.list(groupList), c.list(testersList), c.list(buildList), c.list(assignedList),
    c.list(pendingUploads),
  ]);
  require(uploads.length === 0, 'build_upload_already_exists');
  return { audience: checkAudience(app, groups, testers), ...checkPrior(builds, assigned) };
}

function save(name, receipt) {
  writeFileSync(`${dir}/${name}.json`, JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify(receipt));
}

async function run() {
  const [mode, ipa] = process.argv.slice(2);
  const source = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const env = process.env;
  require(env.CM_BRANCH === BRANCH && env.CM_COMMIT === source && env.STAGING_SIGNIN_COMMIT === source &&
    env.CM_BUILD_DIR === resolve('.') && !env.CM_TAG && !env.CM_PULL_REQUEST_NUMBER && !env.GITHUB_ACTIONS, 'wrong_codemagic_context');
  const c = client();
  const current = await inventory(c);
  if (mode === 'preflight' && !ipa) {
    save('preflight', { status: 'NORMAL_RECOVERY_OWNER_PREFLIGHT', sourceCommit: source, buildNumber: BUILD, ...current });
    return;
  }
  require(mode === 'upload' && ipa, 'wrong_mode');
  const prior = JSON.parse(readFileSync(`${dir}/preflight.json`, 'utf8'));
  assert.deepEqual(prior, { status: 'NORMAL_RECOVERY_OWNER_PREFLIGHT', sourceCommit: source, buildNumber: BUILD, ...current });
  const signed = JSON.parse(readFileSync(`${dir}/signed.json`, 'utf8'));
  require(signed.sourceCommit === source && signed.buildNumber === BUILD && signed.bundleId === BUNDLE &&
    signed.status === 'STAGING_SIGNIN_SIGNED_INTERNAL_ONLY' && signed.signedInternalOnly === true &&
    signed.physicalQualified === false && signed.providerCalls === 0 && digest(signed.ipaSha256) &&
    signed.ipaSha256 === sha(readFileSync(ipa)), 'signed_archive_mismatch');
  const uploadStartedAt = new Date().toISOString();
  save('progress', { status: 'UPLOAD_STARTED', sourceCommit: source, buildNumber: BUILD, uploadStartedAt });
  try {
    execFileSync('app-store-connect', ['publish', '--path', ipa, '--enable-package-validation', '--altool-retries', '1', '--no-color'],
      { stdio: ['ignore', 'pipe', 'pipe'], timeout: 15 * 60 * 1000 });
  } catch { throw Error('upload_uncertain_read_only_inventory_required'); }
  save('upload', { status: 'STAGING_SIGNIN_INTERNAL_UPLOAD_ACCEPTED', sourceCommit: source, buildNumber: BUILD,
    version: signed.version, bundleId: BUNDLE, ipaSha256: signed.ipaSha256, priorBuildId: PRIOR,
    audience: prior.audience, uploads: 1, assignments: 0, uploadStartedAt, processingVerified: false, physicalQualified: false });

}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) run().catch(error => {
  const reason = /^[a-z_]+(?:_\d{3})?$/.test(error.message) ? error.message : 'verification_failed';
  save('failure', { status: 'NORMAL_RECOVERY_DELIVERY_STOPPED', reason, sourceCommit: process.env.CM_COMMIT });
  process.exitCode = 1;
});
