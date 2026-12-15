import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const repository = 'rodriguezdiego326-max/the-way-app';
const app = '6a873baf8b77c8db0eea5054';
const team = '6a873b6283f29eaf6ae84119';
const branch = 'codex/a17-normal-app-recovery-fix';
const workflow = 'solapath-normal-recovery-bootstrap';
const predecessor = '6b21948150f74aa3957795c0';
const previousSource = '423f411c0e1e76551408db6ddb211be897501e79';
const previousBranch = 'codex/a17-normal-app-recovery-diagnostics';
const terminal = new Set(['finished', 'failed', 'canceled', 'timeout', 'skipped']);
const out = 'out/normal-bootstrap-control';
const inventory = `/api/v3/teams/${team}/builds?` + new URLSearchParams({app_id: app, branch, workflow_id: workflow, page_size: '100'});
const require = (condition, reason) => {if (!condition) throw Error(reason);};
const idPattern = /^[a-f0-9]{24}$/;
function record(name, value) {
  mkdirSync(out, {recursive: true});
  writeFileSync(`${out}/${name}.json`, JSON.stringify(value, null, 2) + '\n');
  console.log(JSON.stringify(value));
}

export function validateRequest(request) {
  assert.deepEqual(Object.keys(request).sort(), ['existingBuildId', 'sourceCommit']);
  require(/^[a-f0-9]{40}$/.test(request.sourceCommit), 'invalid_source');
  require(request.existingBuildId === null || idPattern.test(request.existingBuildId), 'invalid_build');
  return request;
}
export function validatePrior(run) {
  require(run?.id === predecessor && run.app_id === app && run.branch === previousBranch &&
    run.commit?.hash === previousSource && run.workflow?.id === 'solapath-normal-recovery-simulator-diagnostics' &&
    run.status === 'failed' && !run.tag && !run.pull_request && !run.remote_access_enabled,
  'predecessor_not_confirmed_failed');
}
export function validateRun(run, id, source) {
  require(idPattern.test(id) && run?.id === id && run.app_id === app && run.workflow?.id === workflow &&
    run.workflow?.source === 'file' && !run.tag && !run.pull_request && !run.remote_access_enabled, 'wrong_build');
  if (terminal.has(run.status) || run.branch != null) require(run.branch === branch, 'wrong_branch');
  if (terminal.has(run.status) || run.commit?.hash != null) require(run.commit?.hash === source, 'wrong_source');
  return run;
}
export function selectExisting(page, request) {
  require(Array.isArray(page.data) && page.data.length <= 1 && !page.cursor &&
    (page.total_pages == null || page.total_pages <= 1), 'ambiguous_inventory');
  if (page.data.length) {
    const run = page.data[0]; validateRun(run, run.id, request.sourceCommit);
    require(!request.existingBuildId || request.existingBuildId === run.id, 'conflicting_existing_build');
    return run.id;
  }
  return request.existingBuildId;
}
async function main() {
  const env = process.env;
  require(env.GITHUB_ACTIONS === 'true' && env.GITHUB_REPOSITORY === repository && env.GITHUB_EVENT_NAME === 'push' &&
    env.GITHUB_REF === 'refs/heads/codex/a17-normal-app-bootstrap-control' && env.GITHUB_RUN_ATTEMPT === '1', 'wrong_context');
  const request = validateRequest(JSON.parse(readFileSync('.github/normal-recovery-bootstrap-request.json', 'utf8')));
  const token = env.CODEMAGIC_API_TOKEN;
  require(typeof token === 'string' && token.length > 8 && !/[\r\n]/.test(token), 'missing_token');
  let posted = false;
  async function api(method, path) {
    const reads = [inventory, `/api/v3/apps/${app}`, `/api/v3/builds/${predecessor}`];
    require(method === 'GET' && (reads.includes(path) || /^\/api\/v3\/builds\/[a-f0-9]{24}$/.test(path)) ||
      method === 'POST' && path === `/api/v3/apps/${app}/builds` && !request.existingBuildId && !posted,
    'unapproved_api');
    if (method === 'POST') posted = true;
    let response;
    try {
      response = await fetch('https://codemagic.io' + path, {method, redirect: 'error', signal: AbortSignal.timeout(30000),
        headers: {'x-auth-token': token, 'Content-Type': 'application/json'},
        body: method === 'POST' ? JSON.stringify({branch, workflow_id: workflow, inputs: {reviewed_commit: request.sourceCommit},
          labels: ['normal-recovery-unsigned-diagnosis'], ssh_access_enabled: false}) : undefined});
    } catch {throw Error(method === 'POST' ? 'launch_uncertain' : 'read_failed');}
    require(response.ok && (method !== 'POST' || response.status === 202), 'codemagic_http_' + response.status);
    const body = await response.text(); require(Buffer.byteLength(body) < 4 * 1024 * 1024, 'oversize_response');
    return JSON.parse(body);
  }
  validatePrior((await api('GET', `/api/v3/builds/${predecessor}`)).data);
  const owned = (await api('GET', `/api/v3/apps/${app}`)).data;
  require(owned?.id === app && owned.team_id === team && owned.archived === false &&
    [`https://github.com/${repository}`, `https://github.com/${repository}.git`, `git@github.com:${repository}.git`].includes(owned.repository?.url), 'wrong_app');
  let id = selectExisting(await api('GET', inventory), request);
  if (!id) {
    const ref = execFileSync('git', ['ls-remote', '--exit-code', 'origin', `refs/heads/${branch}`], {encoding: 'utf8', timeout: 30000}).trim().split(/\s/)[0];
    require(ref === request.sourceCommit, 'branch_changed');
    record('attempt', {status: 'ONE_UNSIGNED_LAUNCH_ATTEMPTED', sourceCommit: request.sourceCommit, predecessor});
    id = (await api('POST', `/api/v3/apps/${app}/builds`)).data?.id;
  }
  require(idPattern.test(id), 'launch_uncertain');
  record('accepted', {status: 'UNSIGNED_BUILD_ACCEPTED', codemagicBuildId: id, sourceCommit: request.sourceCommit,
    signing: false, appleUpload: false, providerCalls: 0});
  const deadline = Date.now() + 45 * 60 * 1000;
  let previous;
  while (Date.now() < deadline) {
    const run = validateRun((await api('GET', `/api/v3/builds/${id}`)).data, id, request.sourceCommit);
    if (run.status !== previous) {
      record('state', {status: run.status, codemagicBuildId: id, sourceCommit: request.sourceCommit}); previous = run.status;
    }
    if (terminal.has(run.status)) {
      record('terminal', {status: run.status, codemagicBuildId: id, sourceCommit: request.sourceCommit, signing: false, appleUpload: false});
      require(run.status === 'finished', 'unsigned_terminal_' + run.status);
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 15000));
  }
  throw Error('preserve_existing_build_on_timeout');
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => {
  const reason = /^[a-z_]+(?:_\d{3})?$/.test(error.message) ? error.message : 'controller_stopped';
  record('failure', {status: 'STOPPED', reason}); process.exitCode = 1;
});
