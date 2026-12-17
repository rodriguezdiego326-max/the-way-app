import { readFileSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { APP, BRANCH, BUILD, BUNDLE, GROUP, PRIOR, checkAudience, checkPrior } from './owner.mjs';
import { makeToken } from '../../scripts/staging-apple-api-auth.mjs';

const app = '/v1/apps/' + APP;
const group = '/v1/betaGroups/' + GROUP;
const relationships = group + '/relationships/builds';
const buildList = '/v1/builds?filter[app]=' + APP + '&limit=200';
const output = (status, extra = {}) => console.log(JSON.stringify({ status, buildNumber: BUILD, ...extra }));
const assert = (condition, reason) => { if (!condition) throw Error(reason); };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const uploadedBuilds = app + '/buildUploads?' + new URLSearchParams({
  'filter[cfBundleVersion]': String(BUILD),
  'filter[cfBundleShortVersionString]': '0.3.1',
  'filter[platform]': 'IOS',
  'fields[buildUploads]': 'cfBundleVersion,cfBundleShortVersionString,createdDate,uploadedDate,platform,state,build',
  limit: '10',
});
let buildId;
let writeAttempted = false;

async function request(path, method = 'GET') {
  const body = method === 'POST' ? JSON.stringify({ data: [{ type: 'builds', id: buildId }] }) : undefined;
  for (let attempt = 0; attempt < (method === 'GET' ? 3 : 1); attempt++) {
    try {
      const response = await fetch('https://api.appstoreconnect.apple.com' + path, {
        method, body, redirect: 'error', signal: AbortSignal.timeout(12000),
        headers: { Authorization: 'Bearer ' + makeToken(process.env), 'Content-Type': 'application/json' },
      });
      assert(response.ok, 'apple_http_' + response.status);
      if (response.status === 204) return;
      const text = await response.text();
      assert(Buffer.byteLength(text) < 2 * 1024 * 1024, 'oversize_response');
      return JSON.parse(text);
    } catch (error) {
      const status = /^apple_http_(\d+)$/.exec(error.message)?.[1];
      if (method !== 'GET' || attempt === 2 || (status && status !== '429' && Number(status) < 500)) throw error;
      await wait(1000 * (attempt + 1));
    }
  }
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
  assert(candidates.length <= 1, 'duplicate_355');
  checkPrior(builds.filter(b => b.attributes?.version !== String(BUILD)), assigned);
  return { audience, candidate: candidates[0], assigned };
}

async function reportUpload() {
  const uploads = await collection(uploadedBuilds);
  assert(uploads.every(row => row.type === 'buildUploads' &&
    row.attributes?.cfBundleVersion === String(BUILD) &&
    row.attributes?.cfBundleShortVersionString === '0.3.1' &&
    row.attributes?.platform === 'IOS'), 'wrong_upload_inventory');
  if (!uploads.length) return { uploadState: 'NOT_LISTED' };
  assert(uploads.length === 1 && uuid.test(uploads[0].id), 'ambiguous_355_upload');
  const upload = uploads[0];
  const state = upload.attributes.state;
  const uploadState = typeof state === 'string' ? state : state?.state;
  assert(['AWAITING_UPLOAD', 'PROCESSING', 'FAILED', 'COMPLETE'].includes(uploadState), 'unknown_upload_state');
  const codes = details => Array.isArray(details) ? details.map(detail => detail.code)
    .filter(code => typeof code === 'string' && /^[A-Za-z0-9_.-]{1,80}$/.test(code)) : [];
  return {
    uploadId: upload.id, uploadState, uploadedDate: upload.attributes.uploadedDate,
    errors: codes(state?.errors), warnings: codes(state?.warnings),
  };
}

async function verifyCandidate(candidate, uploadStartedAt) {
  assert(candidate?.type === 'builds' && uuid.test(candidate.id) && candidate.id !== PRIOR, 'unexpected_355_id');
  assert(candidate.attributes.buildAudienceType === 'INTERNAL_ONLY' && candidate.attributes.expired === false, 'unexpected_355_scope');
  const uploaded = Date.parse(candidate.attributes.uploadedDate);
  assert(uploaded >= uploadStartedAt - 60000, 'unexpected_355_upload_time');
  const path = '/v1/builds/' + candidate.id;
  const [appRecord, version, testers, beta] = await Promise.all([
    request(path + '/app'), request(path + '/preReleaseVersion'),
    collection(path + '/individualTesters?limit=200'), request(path + '/buildBetaDetail'),
  ]);
  assert(appRecord.data?.id === APP && version.data?.attributes?.version === '0.3.1' &&
    version.data.attributes.platform === 'IOS' && testers.length === 0, 'unexpected_355_details');
  return beta.data?.attributes?.internalBuildState;
}

async function main() {
  assert(process.env.CM_BRANCH === BRANCH && process.env.CM_COMMIT === process.env.STAGING_SIGNIN_COMMIT, 'wrong_ci_source');
  const receipt = JSON.parse(readFileSync('out/normal-app-delivery/upload.json', 'utf8'));
  const uploadStartedAt = Date.parse(receipt.uploadStartedAt);
  assert(receipt.status === 'STAGING_SIGNIN_INTERNAL_UPLOAD_ACCEPTED' &&
    receipt.sourceCommit === process.env.CM_COMMIT && receipt.buildNumber === BUILD &&
    receipt.version === '0.3.1' && receipt.bundleId === BUNDLE && receipt.uploads === 1 &&
    receipt.audience?.appId === APP && receipt.audience.groupId === GROUP &&
    receipt.audience.testerCount === 1 && receipt.audience.internalOnly === true &&
    Number.isFinite(uploadStartedAt), 'missing_accepted_upload_receipt');
  const deadline = Date.now() + 300000;
  let lastStatus;
  let upload;
  do {
    const { audience, candidate, assigned } = await readInventory();
    const processingState = candidate?.attributes?.processingState || 'NOT_LISTED';
    if (!upload || processingState !== lastStatus || Date.now() + 12000 >= deadline) {
      try {
        upload = await reportUpload();
        output('APPLE_355_UPLOAD_STATUS', upload);
      } catch (error) {
        if (!/^apple_http_\d+$/.test(error.message)) throw error;
        output('APPLE_355_UPLOAD_STATUS_UNAVAILABLE', { reason: error.message });
      }
      assert(upload?.uploadState !== 'FAILED', 'apple_confirmed_upload_failed');
    }
    assert(!['FAILED', 'INVALID'].includes(processingState), 'apple_355_' + processingState.toLowerCase());
    if (processingState !== lastStatus) {
      output('APPLE_355_STATUS', { processingState });
      lastStatus = processingState;
    }
    if (processingState === 'VALID') {
      const internalBuildState = await verifyCandidate(candidate, uploadStartedAt);
      assert(['READY_FOR_BETA_TESTING', 'IN_BETA_TESTING', 'READY_FOR_BETA_SUBMISSION'].includes(internalBuildState), 'unexpected_355_beta_state');
      buildId = candidate.id;
      if (assigned.some(row => row.id === buildId) && internalBuildState === 'IN_BETA_TESTING') {
        output('STAGING_355_OWNER_TESTFLIGHT_AVAILABLE', {
          sourceCommit: receipt.sourceCommit, buildId, processingState, internalBuildState, audience, uploadedAgain: false,
        });
        return;
      }
      if (!assigned.some(row => row.id === buildId) && !writeAttempted) {
        writeAttempted = true;
        try {
          await request(relationships, 'POST');
        } catch (error) {
          output('APPLE_355_ASSIGNMENT_NEEDS_READBACK', { reason: /^apple_http_\d+$/.test(error.message) ? error.message : 'transport' });
        }
      }
    }
    await wait(11000);
  } while (Date.now() < deadline);
  output(writeAttempted ? 'APPLE_355_ASSIGNMENT_UNVERIFIED' : 'APPLE_355_STILL_PENDING', {
    processingState: lastStatus, uploadState: upload?.uploadState, buildId,
  });
  process.exitCode = 1;
}
main().catch(error => {
  output('STAGING_355_DISTRIBUTION_STOPPED', { reason: /^[a-z0-9_]+$/.test(error.message) ? error.message : 'apple_service_or_transport' });
  process.exitCode = 1;
});
