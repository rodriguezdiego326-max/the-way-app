import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { APP as appleApp, BRANCH, BUILD, BUNDLE, GROUP, OWNER_HASH, PRIOR } from './owner.mjs';

const app = '6a873baf8b77c8db0eea5054';
const repository = 'rodriguezdiego326-max/the-way-app';
const workflow = 'solapath-ios-staging-signin';
const control = 'codex/ios-staging-today-smoke-monitor';
const directory = 'out/staging-today-monitor';
const candidate = 'cba71ebd2355412a13bc4eb0f932d9be94b6a316';
const buildId = /^[0-9a-f]{24}$/;
const terminal = new Set(['finished', 'failed', 'canceled', 'timeout', 'skipped']);
// Never search for or launch a replacement build.
const acceptedBuild = '6b222a0e50f74aa39577d29a';
const require = (ok, reason) => { if (!ok) throw Error(reason); };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function record(name, value) {
  mkdirSync(directory, { recursive: true });
  writeFileSync(`${directory}/${name}.json`, JSON.stringify(value, null, 2) + '\n');
  console.log(JSON.stringify(value));
}

export function checkReceipts(signed, delivery, source) {
  require(signed?.sourceCommit === source && signed.buildNumber === BUILD &&
    /^[0-9a-f]{64}$/.test(signed.ipaSha256), 'wrong_signing_receipt');
  require(delivery?.status === 'STAGING_SIGNIN_INTERNAL_UPLOAD_ACCEPTED' && delivery.sourceCommit === source &&
    delivery.buildNumber === BUILD && delivery.version === '0.3.1' && delivery.ipaSha256 === signed.ipaSha256 &&
    delivery.priorBuildId === PRIOR && delivery.bundleId === BUNDLE &&
    delivery.uploads === 1 && delivery.assignments === 0 &&
    delivery.processingVerified === false && delivery.physicalQualified === false, 'wrong_upload_receipt');
  assert.deepEqual(delivery.audience, { appId: appleApp, bundleId: BUNDLE, groupId: GROUP, testerIdSha256: OWNER_HASH,
    testerCount: 1, internalOnly: true, automaticDistribution: false });
  return { signed, delivery };
}

function checkRun(run, id, source) {
  require(buildId.test(id) && run?.id === id && run.app_id === app && run.workflow?.id === workflow &&
    run.workflow?.source === 'file' && !run.tag && !run.pull_request && !run.remote_access_enabled, 'wrong_build');
  const needExact = terminal.has(run.status);
  if (needExact || run.branch != null) require(run.branch === BRANCH, 'wrong_branch');
  if (needExact || run.commit?.hash != null) require(run.commit?.hash === source, 'wrong_commit');
  return run;
}

function createAPI() {
  const token = process.env.CODEMAGIC_API_TOKEN;
  require(typeof token === 'string' && token.length > 8 && !/[\r\n]/.test(token), 'missing_token');
  const root = `/api/v3/builds/${acceptedBuild}`;
  return async (method, path) => {
    require(method === 'GET' && (path === root || path === root + '/actions?page_size=100' ||
      (path.startsWith(root + '/actions/') && /^[a-zA-Z0-9_-]+\/log\?max_bytes=65536$/.test(path.slice((root + '/actions/').length)))),
    'unapproved_api');
    let response;
    try {
      response = await fetch('https://codemagic.io' + path, {
        method: 'GET', redirect: 'error', signal: AbortSignal.timeout(30000),
        headers: { 'x-auth-token': token },
      });
    } catch { throw Error('read_failed'); }
    require(response.ok, 'codemagic_http_' + response.status);
    const body = await response.text();
    require(Buffer.byteLength(body) < 4 * 1024 * 1024, 'oversize_response');
    try { return JSON.parse(body); } catch { throw Error('read_invalid_json'); }
  };
}

async function terminalEvidence(api, id, source) {
  const actions = await api('GET', `/api/v3/builds/${id}/actions?page_size=100`);
  require(Array.isArray(actions.data) && actions.total_pages <= 1, 'incomplete_actions');
  let signed;
  let delivery;
  for (const action of actions.data.filter(a => a.type === 'script' && a.finished_at)) {
    require(/^[a-zA-Z0-9_-]+$/.test(action.id), 'invalid_action');
    const log = (await api('GET', `/api/v3/builds/${id}/actions/${action.id}/log?max_bytes=65536`)).data;
    if (log?.state !== 'available') continue;
    for (const line of log.text.split('\n')) {
      const match = line.match(/^Verified staging-only signed IPA ([0-9a-f]{40}) (\d+) SHA-256 ([0-9a-f]{64})$/);
      if (match) {
        const record = { sourceCommit: match[1], buildNumber: Number(match[2]), ipaSha256: match[3] };
        if (signed) assert.deepEqual(signed, record);
        signed = record;
      }
      if (!line.startsWith('{')) continue;
      let item;
      try { item = JSON.parse(line); } catch { continue; }
      if (item.status !== 'STAGING_SIGNIN_INTERNAL_UPLOAD_ACCEPTED') continue;
      if (delivery) assert.deepEqual(delivery, item);
      delivery = item;
    }
  }
  return signed && delivery ? checkReceipts(signed, delivery, source) : null;
}

async function main() {
  const env = process.env;
  require(env.GITHUB_ACTIONS === 'true' && env.GITHUB_REPOSITORY === repository &&
    env.GITHUB_REF === `refs/heads/${control}` && env.GITHUB_EVENT_NAME === 'push' && env.GITHUB_RUN_ATTEMPT === '1', 'wrong_controller_context');
  const source = candidate;
  const id = acceptedBuild;
  const api = createAPI();
  record('state', { status: 'MONITORING_ACCEPTED_BUILD', sourceCommit: source, codemagicBuildId: id });
  const deadline = Date.now() + 40 * 60 * 1000;
  while (Date.now() < deadline) {
    let readback;
    try {
      readback = await api('GET', `/api/v3/builds/${id}`);
    } catch (error) {
      if (!/^(read_failed|read_invalid_json|codemagic_http_(404|429|5[0-9]{2}))$/.test(error.message)) throw error;
      await wait(15000);
      continue;
    }
    const run = checkRun(readback.data, id, source);
    if (terminal.has(run.status)) {
      record('terminal', { status: run.status, sourceCommit: source, codemagicBuildId: id });
      require(run.status === 'finished', 'signing_terminal_' + run.status);
      const proof = await terminalEvidence(api, id, source);
      if (proof) {
        record('verified', { ...proof, codemagicBuildId: id });
        return;
      }
    }
    await wait(12000);
  }
  throw Error('monitor_stopped_preserve_same_build');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => {
  const reason = /^[a-z_]+(?:_\d{3})?$/.test(error.message) ? error.message : 'controller_stopped';
  record('failure', { status: 'CONTROLLER_STOPPED', reason });
  process.exitCode = 1;
});
