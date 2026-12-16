import { setTimeout as wait } from 'node:timers/promises';
import { APP, BUILD, GROUP, PRIOR, checkAudience, checkPrior } from './owner.mjs';
import { makeToken } from '../../scripts/staging-apple-api-auth.mjs';

const app = '/v1/apps/' + APP;
const group = '/v1/betaGroups/' + GROUP;
const relationships = group + '/relationships/builds';
const buildList = '/v1/builds?filter[app]=' + APP + '&limit=200';
const output = (status, extra = {}) => console.log(JSON.stringify({ status, buildNumber: BUILD, ...extra }));
const assert = (condition, reason) => { if (!condition) throw Error(reason); };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
let buildId;
let writeAttempted = false;

async function request(path, method = 'GET') {
  const body = method === 'POST' ? JSON.stringify({ data: [{ type: 'builds', id: buildId }] }) : undefined;
  const response = await fetch('https://api.appstoreconnect.apple.com' + path, {
    method, body, redirect: 'error', signal: AbortSignal.timeout(12000),
    headers: { Authorization: 'Bearer ' + makeToken(process.env), 'Content-Type': 'application/json' },
  });
  assert(response.ok, 'apple_http_' + response.status);
  if (response.status === 204) return;
  const text = await response.text();
  assert(Buffer.byteLength(text) < 2 * 1024 * 1024, 'oversize_response');
  return JSON.parse(text);
}

async function collection(path) {
  const result = await request(path);
  assert(Array.isArray(result.data) && !result.links?.next, 'incomplete_inventory');
  return result.data;
}

async function readInventory() {
  const [appRecord, groups, testers, builds, assigned] = await Promise.all([
    request(app), collection(app + '/betaGroups?limit=200'), collection(group + '/betaTesters?limit=200'),
    collection(buildList), collection(relationships + '?limit=200'),
  ]);
  const audience = checkAudience(appRecord.data, groups, testers);
  const candidates = builds.filter(b => b.attributes?.version === String(BUILD));
  assert(candidates.length <= 1, 'duplicate_348');
  checkPrior(builds.filter(b => b.attributes?.version !== String(BUILD)), assigned);
  return { audience, candidate: candidates[0], assigned };
}

async function verifyCandidate(candidate) {
  assert(candidate?.type === 'builds' && uuid.test(candidate.id) && candidate.id !== PRIOR, 'unexpected_348_id');
  assert(candidate.attributes.buildAudienceType === 'INTERNAL_ONLY' && candidate.attributes.expired === false, 'unexpected_348_scope');
  const uploaded = Date.parse(candidate.attributes.uploadedDate);
  assert(uploaded >= Date.parse('2026-12-16T20:00:00Z') && uploaded < Date.parse('2026-12-16T20:15:00Z'), 'unexpected_348_upload_time');
  const path = '/v1/builds/' + candidate.id;
  const [appRecord, version, testers, beta] = await Promise.all([
    request(path + '/app'), request(path + '/preReleaseVersion'),
    collection(path + '/individualTesters?limit=200'), request(path + '/buildBetaDetail'),
  ]);
  assert(appRecord.data?.id === APP && version.data?.attributes?.version === '0.3.1' &&
    version.data.attributes.platform === 'IOS' && testers.length === 0, 'unexpected_348_details');
  return beta.data?.attributes?.internalBuildState;
}

async function main() {
  assert(process.env.CM_BRANCH === 'codex/ios-staging-family-expiry-distribution' && process.env.CM_COMMIT === process.env.EXPIRY_DISTRIBUTION_COMMIT, 'wrong_ci_source');
  const deadline = Date.now() + 185000;
  let lastStatus;
  do {
    const { audience, candidate, assigned } = await readInventory();
    const processingState = candidate?.attributes?.processingState || 'NOT_LISTED';
    assert(!['FAILED', 'INVALID'].includes(processingState), 'apple_348_' + processingState.toLowerCase());
    if (processingState !== lastStatus) {
      output('APPLE_348_STATUS', { processingState });
      lastStatus = processingState;
    }
    if (processingState === 'VALID') {
      const internalBuildState = await verifyCandidate(candidate);
      assert(['READY_FOR_BETA_TESTING', 'IN_BETA_TESTING', 'READY_FOR_BETA_SUBMISSION'].includes(internalBuildState), 'unexpected_348_beta_state');
      buildId = candidate.id;
      if (assigned.some(row => row.id === buildId) && internalBuildState === 'IN_BETA_TESTING') {
        output('STAGING_348_OWNER_TESTFLIGHT_AVAILABLE', { buildId, processingState, internalBuildState, audience, uploadedAgain: false });
        return;
      }
      if (!assigned.some(row => row.id === buildId) && !writeAttempted) {
        writeAttempted = true;
        try {
          await request(relationships, 'POST');
        } catch (error) {
          output('APPLE_348_ASSIGNMENT_NEEDS_READBACK', { reason: /^apple_http_\d+$/.test(error.message) ? error.message : 'transport' });
        }
      }
    }
    await wait(10000);
  } while (Date.now() < deadline);
  output(writeAttempted ? 'APPLE_348_ASSIGNMENT_UNVERIFIED' : 'APPLE_348_STILL_PENDING', { processingState: lastStatus, buildId });
  process.exitCode = 1;
}
main().catch(error => {
  output('STAGING_348_DISTRIBUTION_STOPPED', { reason: /^[a-z0-9_]+$/.test(error.message) ? error.message : 'apple_service_or_transport' });
  process.exitCode = 1;
});
