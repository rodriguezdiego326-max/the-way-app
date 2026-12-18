import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const BRANCH = 'codex/ios-sandbox-grace-362-api';

const app = '6a873baf8b77c8db0eea5054';
const team = '6a873b6283f29eaf6ae84119';
const repository = 'rodriguezdiego326-max/the-way-app';
const workflow = 'solapath-apple-sandbox-grace';
const control = 'codex/ios-sandbox-grace-362-control';
const directory = 'out/apple-sandbox-grace-control';
const base = '6af6707d93997a5ee3ce797354818ad08e8a60d9';
const candidate = 'fe380a6ad9367e40e81056288eb3c58b6c927ec7';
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

function checkReceipt(item, source) {
  require(item.status === 'APPLE_SANDBOX_GRACE_VERIFIED' && item.sourceCommit === source &&
    item.appId === '6803636196' && item.production === false && item.sandbox === true &&
    typeof item.changed === 'boolean' &&
    ['ALL_RENEWALS','PAID_TO_PAID_ONLY',null].includes(item.renewalType) &&
    ['THREE_DAYS','SIXTEEN_DAYS','TWENTY_EIGHT_DAYS',null].includes(item.duration),
  'wrong_grace_receipt');
  return {status:item.status,sourceCommit:source,appId:item.appId,changed:item.changed,
    production:false,sandbox:true,renewalType:item.renewalType,duration:item.duration};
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
    labels: ['sandbox-grace-only'], ssh_access_enabled: false };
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
  let receipt;
  for (const action of actions.data.filter(a => a.type === 'script' && a.finished_at)) {
    require(/^[a-zA-Z0-9_-]+$/.test(action.id), 'invalid_action');
    const log = (await api('GET', `/api/v3/builds/${id}/actions/${action.id}/log?max_bytes=65536`)).data;
    if (log?.state !== 'available') continue;
    for (const line of log.text.split('\n')) {
      if (!line.startsWith('{')) continue;
      let item;
      try { item = JSON.parse(line); } catch { continue; }
      if (item.status === 'APPLE_SANDBOX_GRACE_STOPPED' && /^[a-z_]+(?:_\d{3})?$/.test(item.reason)) {
        record('apple-stop', {status:item.status,reason:item.reason});
      }
      if (item.status === 'APPLE_SANDBOX_GRACE_VERIFIED') {
        if (receipt) assert.deepEqual(receipt, item);
        receipt = checkReceipt(item, source);
      }
    }
  }
  return receipt ?? null;
}

async function main() {
  const env = process.env;
  require(env.GITHUB_ACTIONS === 'true' && env.GITHUB_REPOSITORY === repository &&
    env.GITHUB_REF === `refs/heads/${control}` && env.GITHUB_EVENT_NAME === 'push' && env.GITHUB_RUN_ATTEMPT === '1', 'wrong_controller_context');
  require(JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8')).before === candidate,'wrong_parent');
  const source = candidate;
  const comparison = JSON.parse(readFileSync(`${directory}/comparison.json`, 'utf8'));
  require(comparison.base_commit?.sha === base && comparison.merge_base_commit?.sha === base &&
    comparison.commits?.at(-1)?.sha === source && comparison.status === 'ahead' &&
    comparison.ahead_by === 1 && comparison.behind_by === 0 && comparison.files?.length === 3 &&
    comparison.files.every(file => ['modified', 'added'].includes(file.status)), 'unexpected_candidate_scope');
  assert.deepEqual(comparison.files.map(file => file.filename).sort(), [
    'codemagic.yaml',
    'scripts/sandbox-grace.mjs',
    'scripts/test-sandbox-grace.mjs',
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
  const deadline = Date.now() + 18 * 60 * 1000;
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
      const proof = await terminalEvidence(api, id, source);
      require(run.status === 'finished', 'codemagic_terminal_' + run.status);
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
