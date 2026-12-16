import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const BRANCH = 'codex/ios-sandbox-plan-verification';
const BUILD = 283;

const app = '6a873baf8b77c8db0eea5054';
const team = '6a873b6283f29eaf6ae84119';
const repository = 'rodriguezdiego326-max/the-way-app';
const workflow = 'solapath-ios-storekit-reconciliation';
const control = 'codex/ios-sandbox-plan-upload';
const directory = 'out/storekit-delivery-control';
const base = '68e8ace81cce545af898c89d22ff94aa5f17c7be';
const candidate = '0c6f259f956cf81d972062d6b2eeb3240678e74f';
const buildId = /^[0-9a-f]{24}$/;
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
  require(signed?.status === 'STOREKIT_INTERNAL_ARCHIVE_VERIFIED' && signed.sourceCommit === source &&
    signed.buildNumber === BUILD && /^[0-9a-f]{64}$/.test(signed.ipaSha256), 'wrong_signing_receipt');
  require(delivery?.status === 'STOREKIT_INTERNAL_UPLOAD_ACCEPTED' && delivery.sourceCommit === source &&
    delivery.buildNumber === BUILD && delivery.ipaSha256 === signed.ipaSha256, 'wrong_upload_receipt');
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
    labels: ['storekit-283-internal'], ssh_access_enabled: false };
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
    try { return JSON.parse(text); } catch {
      throw Error(method === 'POST' ? 'launch_uncertain' : 'read_invalid_json');
    }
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
      if (!line.startsWith('{')) continue;
      let item;
      try { item = JSON.parse(line); } catch { continue; }
      if (item.status === 'STOREKIT_INTERNAL_ARCHIVE_VERIFIED') {
        if (signed) assert.deepEqual(signed, item);
        signed = item;
      }
      if (item.status === 'STOREKIT_INTERNAL_UPLOAD_ACCEPTED') {
        if (delivery) assert.deepEqual(delivery, item);
        delivery = item;
      }
    }
  }
  return signed && delivery ? checkReceipts(signed, delivery, source) : null;
}

async function main() {
  const env = process.env;
  require(env.GITHUB_ACTIONS === 'true' && env.GITHUB_REPOSITORY === repository &&
    env.GITHUB_REF === `refs/heads/${control}` && env.GITHUB_EVENT_NAME === 'push' && env.GITHUB_RUN_ATTEMPT === '1', 'wrong_controller_context');
  const source = candidate;
  const proof = JSON.parse(readFileSync(`${directory}/qualification.json`, 'utf8'));
  require(proof.id === 49735703855 && proof.head_sha === '1865cc19ad05d4c2fdf08ff8f3227dc098f777db' && proof.conclusion === 'success' &&
    proof.path === '.github/workflows/sermon-normal-app-dual-compile.yml' && proof.run_attempt === 1, 'missing_native_baseline_qualification');
  const comparison = JSON.parse(readFileSync(`${directory}/comparison.json`, 'utf8'));
  require(comparison.base_commit?.sha === base && comparison.merge_base_commit?.sha === base &&
    comparison.commits?.at(-1)?.sha === source && comparison.status === 'ahead' &&
    comparison.ahead_by === 3 && comparison.behind_by === 0 && comparison.files?.length === 3 &&
    comparison.files.every(file => file.status === 'modified'), 'unexpected_candidate_scope');
  assert.deepEqual(comparison.files.map(file => file.filename).sort(), [
    'codemagic.yaml',
    'src/components/AppleSubscriptionTesting.tsx',
    'tests/subscriptions/apple-sandbox-review-ui.test.mjs',
  ]);
  const api = createAPI(source);
  const ownerApp = (await api('GET', `/api/v3/apps/${app}`)).data;
  require(ownerApp?.id === app && ownerApp.team_id === team && ownerApp.archived === false &&
    [`https://github.com/${repository}`, `https://github.com/${repository}.git`, `git@github.com:${repository}.git`].includes(ownerApp.repository?.url), 'wrong_codemagic_app');
  const pending = await api('GET', inventory);
  require(Array.isArray(pending.data) && pending.data.length <= 1 && !pending.cursor, 'ambiguous_build_inventory');
  let id = pending.data[0]?.id;
  if (id) {
    checkRun(pending.data[0], id, source);
  } else {
    const ref = execFileSync('gh', ['api', `repos/${repository}/git/ref/heads/${BRANCH}`, '--jq', '.object.sha'],
      { encoding: 'utf8', timeout: 30000 }).trim();
    require(ref === source, 'signing_branch_changed');
    record('state', { status: 'LAUNCH_ATTEMPTED', sourceCommit: source });
    id = (await api('POST', `/api/v3/apps/${app}/builds`)).data?.id;
  }
  require(buildId.test(id), 'launch_uncertain');
  record('state', { status: 'BUILD_ACCEPTED', sourceCommit: source, codemagicBuildId: id });
  const deadline = Date.now() + 55 * 60 * 1000;
  while (Date.now() < deadline) {
    let readback;
    try {
      readback = await api('GET', `/api/v3/builds/${id}`);
    } catch (error) {
      if (!/^(read_failed|read_invalid_json|codemagic_http_(404|429|5[0-9]{2}))$/.test(error.message)) throw error;
      await wait(12000);
      continue;
    }
    if (readback?.data == null || (readback.data.id === id && !readback.data.workflow && !terminal.has(readback.data.status))) {
      await wait(12000);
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
