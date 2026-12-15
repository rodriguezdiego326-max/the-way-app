import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { APP as appleApp, BRANCH, BUILD, BUNDLE, GROUP, OWNER_HASH, PRIOR } from './owner.mjs';

const app = '6a873baf8b77c8db0eea5054';
const team = '6a873b6283f29eaf6ae84119';
const repository = 'rodriguezdiego326-max/the-way-app';
const workflow = 'solapath-normal-recovery-owner';
const control = 'codex/a17-normal-app-recovery-capacity-control';
const directory = 'out/normal-app-control';
const buildId = /^[0-9a-f]{24}$/;
const previousBuild = '6b21859050f74aa395778db1';
const previousSource = '09787dead08e2a12fcfe683eb174eaff078ba92e';
const terminal = new Set(['finished', 'failed', 'canceled', 'timeout', 'skipped']);
const inventory = `/api/v3/teams/${team}/builds?` + new URLSearchParams({ app_id: app, branch: BRANCH, workflow_id: workflow, page_size: '100' });
const require = (ok, reason) => { if (!ok) throw Error(reason); };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function record(name, value) {
  mkdirSync(directory, { recursive: true });
  writeFileSync(`${directory}/${name}.json`, JSON.stringify(value, null, 2) + '\n');
  console.log(JSON.stringify(value));
}

export function checkReceipts(signed, delivery, source) {
  require(signed?.status === 'NORMAL_RECOVERY_SIGNED_INTERNAL_ONLY' && signed.sourceCommit === source &&
    signed.bundleId === BUNDLE && signed.buildNumber === BUILD && signed.version === '0.3.1' && signed.teamId === '7WQC9DJXPS' &&
    signed.signedInternalOnly === true && signed.signedResourcesMatchUnsigned === true && signed.physicalQualified === false &&
    signed.providerCalls === 0 && signed.releaseReady === false &&
    [signed.ipaSha256, signed.signedExecutableSha256, signed.simulatorReceiptSha256].every(v => /^[0-9a-f]{64}$/.test(v)), 'wrong_signing_receipt');
  require(delivery?.status === 'NORMAL_RECOVERY_OWNER_TESTFLIGHT_AVAILABLE' && delivery.sourceCommit === source &&
    delivery.buildNumber === BUILD && delivery.version === signed.version && delivery.ipaSha256 === signed.ipaSha256 &&
    delivery.priorBuildId === PRIOR && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(delivery.buildId) &&
    delivery.buildId !== PRIOR && delivery.processingState === 'VALID' && delivery.buildAudienceType === 'INTERNAL_ONLY' &&
    delivery.internalBuildState === 'IN_BETA_TESTING' && delivery.individualTesters === 0 && delivery.uploads === 1 &&
    delivery.assignments === 1 && delivery.providerCalls === 0 && delivery.physicalQualified === false && delivery.releaseReady === false,
  'wrong_delivery_receipt');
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

function createAPI(source) {
  const token = process.env.CODEMAGIC_API_TOKEN;
  require(typeof token === 'string' && token.length > 8 && !/[\r\n]/.test(token), 'missing_token');
  const payload = { branch: BRANCH, workflow_id: workflow, inputs: { reviewed_commit: source },
    labels: ['normal-app-recovery-342'], ssh_access_enabled: false };
  return async (method, path) => {
    const allowed = method === 'GET' && (path === `/api/v3/apps/${app}` || path === inventory ||
      /^\/api\/v3\/builds\/[a-f0-9]{24}(?:\/actions\?page_size=100|\/actions\/[a-zA-Z0-9_-]+\/log\?max_bytes=65536)?$/.test(path));
    require(allowed || (method === 'POST' && path === `/api/v3/apps/${app}/builds`), 'unapproved_api');
    let response;
    try {
      response = await fetch('https://codemagic.io' + path, { method, redirect: 'error', signal: AbortSignal.timeout(30000),
        headers: { 'x-auth-token': token, 'Content-Type': 'application/json' },
        body: method === 'POST' ? JSON.stringify(payload) : undefined });
    } catch { throw Error(method === 'POST' ? 'launch_uncertain' : 'read_failed'); }
    require(response.ok && (method !== 'POST' || response.status === 202), 'codemagic_http_' + response.status);
    const text = await response.text();
    require(Buffer.byteLength(text) < 4 * 1024 * 1024, 'oversize_response');
    return JSON.parse(text);
  };
}

async function terminalEvidence(api, id, source) {
  const actions = await api('GET', `/api/v3/builds/${id}/actions?page_size=100`);
  require(Array.isArray(actions.data) && actions.total_pages <= 1, 'incomplete_actions');
  const receipts = new Map();
  for (const action of actions.data.filter(a => a.type === 'script' && a.finished_at)) {
    require(/^[a-zA-Z0-9_-]+$/.test(action.id), 'invalid_action');
    const log = (await api('GET', `/api/v3/builds/${id}/actions/${action.id}/log?max_bytes=65536`)).data;
    if (log?.state !== 'available') continue;
    for (const line of log.text.split('\n')) {
      if (!line.startsWith('{')) continue;
      let item;
      try { item = JSON.parse(line); } catch { continue; }
      if (!['NORMAL_RECOVERY_SIGNED_INTERNAL_ONLY', 'NORMAL_RECOVERY_OWNER_TESTFLIGHT_AVAILABLE'].includes(item.status)) continue;
      if (receipts.has(item.status)) assert.deepEqual(receipts.get(item.status), item);
      receipts.set(item.status, item);
    }
  }
  if (receipts.size !== 2) return null;
  return checkReceipts(receipts.get('NORMAL_RECOVERY_SIGNED_INTERNAL_ONLY'), receipts.get('NORMAL_RECOVERY_OWNER_TESTFLIGHT_AVAILABLE'), source);
}

async function main() {
  const env = process.env;
  require(env.GITHUB_ACTIONS === 'true' && env.GITHUB_REPOSITORY === repository &&
    env.GITHUB_REF === `refs/heads/${control}` && env.GITHUB_EVENT_NAME === 'push' && env.GITHUB_RUN_ATTEMPT === '1', 'wrong_controller_context');
  const source = readFileSync('tests/sermon-normal-app-delivery/reviewed-signing-commit.txt', 'utf8').trim();
  require(/^[0-9a-f]{40}$/.test(source), 'invalid_reviewed_source');
  const pin = JSON.parse(readFileSync('tests/sermon-normal-app-delivery/native-qualification.json', 'utf8'));
  const proof = JSON.parse(readFileSync(`${directory}/qualification.json`, 'utf8'));
  require(proof.status === 'CAPACITY_FALLBACK_VERIFIED' && proof.sourceCommit === pin.sourceCommit &&
    proof.nativeRunId === pin.runId && JSON.stringify(proof.stoppedControllerIds) === '[49613203724,49613895670]' &&
    proof.stoppedSigningControllerId === 49614144495 && proof.nativeQualificationRequiredBeforeSigning === true, 'missing_capacity_fallback_proof');
  const api = createAPI(source);
  const ownerApp = (await api('GET', `/api/v3/apps/${app}`)).data;
  require(ownerApp?.id === app && ownerApp.team_id === team && ownerApp.archived === false &&
    [`https://github.com/${repository}`, `https://github.com/${repository}.git`, `git@github.com:${repository}.git`].includes(ownerApp.repository?.url), 'wrong_codemagic_app');
  const previous = checkRun((await api('GET', `/api/v3/builds/${previousBuild}`)).data, previousBuild, previousSource);
  require(previous.status === 'failed', 'previous_build_not_terminal');
  const pending = await api('GET', inventory);
  require(Array.isArray(pending.data) && pending.data.length >= 1 && pending.data.length <= 2 && !pending.cursor &&
    pending.data.filter(item => item.id === previousBuild).length === 1, 'ambiguous_build_inventory');
  const remaining = pending.data.find(item => item.id !== previousBuild);
  let id = remaining?.id;
  if (remaining) {
    checkRun(remaining, id, source);
  } else {
    const ref = execFileSync('git', ['ls-remote', '--exit-code', 'origin', `refs/heads/${BRANCH}`], { encoding: 'utf8', timeout: 30000 }).trim().split(/\s/)[0];
    require(ref === source, 'signing_branch_changed');
    record('state', { status: 'LAUNCH_ATTEMPTED', sourceCommit: source });
    id = (await api('POST', `/api/v3/apps/${app}/builds`)).data?.id;
  }
  require(buildId.test(id) && id !== previousBuild, 'launch_uncertain');
  record('state', { status: 'BUILD_ACCEPTED', sourceCommit: source, codemagicBuildId: id });
  const deadline = Date.now() + 70 * 60 * 1000;
  while (Date.now() < deadline) {
    const run = checkRun((await api('GET', `/api/v3/builds/${id}`)).data, id, source);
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
