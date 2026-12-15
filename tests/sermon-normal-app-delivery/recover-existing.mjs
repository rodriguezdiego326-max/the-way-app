import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkReceipts } from './controller.mjs';

const id = '6b21872650f74aa395778e7c';
const source = 'f110c5cc7395ebf4a54109b893804a12733157fb';
const app = '6a873baf8b77c8db0eea5054';
const branch = 'codex/a17-normal-app-recovery-sign';
const stepRoot = '/api/v3/builds/' + id;
const output = 'out/normal-app-control';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const terminal = new Set(['finished', 'failed', 'canceled', 'timeout', 'skipped']);

function record(name, value) {
  mkdirSync(output, { recursive: true });
  writeFileSync(output + '/' + name + '.json', JSON.stringify(value, null, 2) + '\n');
  console.log(JSON.stringify(value));
}

async function get(path) {
  assert.ok(path === stepRoot || path === stepRoot + '/actions?page_size=100' ||
    (path.startsWith(stepRoot + '/actions/') && /^[A-Za-z0-9_-]+\/log\?max_bytes=65536$/.test(path.slice((stepRoot + '/actions/').length))));
  const controller = process.env.CODEMAGIC_API_TOKEN;
  assert.ok(typeof controller === 'string' && controller.length > 8 && !/[\r\n]/.test(controller));
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const response = await fetch('https://codemagic.io' + path, {
        method: 'GET', redirect: 'error', signal: AbortSignal.timeout(20000),
        headers: { 'x-auth-token': controller, Accept: 'application/json' },
      });
      if (response.ok) {
        const body = await response.text();
        if (Buffer.byteLength(body) <= 4 * 1024 * 1024) {
          const payload = JSON.parse(body);
          if (payload && typeof payload === 'object') return payload;
        }
      } else if (![404, 429, 500, 502, 503, 504].includes(response.status)) {
        return { unrecoverableStatus: response.status };
      }
    } catch { /* A transient read never triggers a build request. */ }
    await wait(2000 * (attempt + 1));
  }
  return null;
}

function matchBuild(build) {
  assert.equal(build?.id, id);
  assert.equal(build.app_id, app);
  assert.equal(build.workflow?.id, 'solapath-normal-recovery-owner');
  assert.equal(build.workflow.source, 'file');
  assert.ok(!build.tag && !build.pull_request && !build.remote_access_enabled);
  if (build.branch != null || terminal.has(build.status)) assert.equal(build.branch, branch);
  if (build.commit?.hash != null || terminal.has(build.status)) assert.equal(build.commit?.hash, source);
}

async function receipts() {
  const actions = await get(stepRoot + '/actions?page_size=100');
  if (!Array.isArray(actions?.data) || actions.total_pages > 1) return null;
  const collected = new Map();
  for (const item of actions.data.filter(entry => entry.type === 'script' && entry.finished_at)) {
    assert.match(item.id, /^[A-Za-z0-9_-]+$/);
    const log = (await get(stepRoot + '/actions/' + item.id + '/log?max_bytes=65536'))?.data;
    if (log?.state !== 'available' || typeof log.text !== 'string') continue;
    for (const line of log.text.split('\n')) {
      if (!line.startsWith('{')) continue;
      let data;
      try { data = JSON.parse(line); } catch { continue; }
      if (!['NORMAL_RECOVERY_SIGNED_INTERNAL_ONLY', 'NORMAL_RECOVERY_OWNER_TESTFLIGHT_AVAILABLE'].includes(data.status)) continue;
      if (collected.has(data.status)) assert.deepEqual(collected.get(data.status), data);
      collected.set(data.status, data);
    }
  }
  if (collected.size !== 2) return null;
  return checkReceipts(collected.get('NORMAL_RECOVERY_SIGNED_INTERNAL_ONLY'), collected.get('NORMAL_RECOVERY_OWNER_TESTFLIGHT_AVAILABLE'), source);
}

async function main() {
  const env = process.env;
  assert.equal(env.GITHUB_REPOSITORY, 'rodriguezdiego326-max/the-way-app');
  assert.equal(env.GITHUB_REF, 'refs/heads/codex/a17-normal-app-recovery-existing-build');
  assert.equal(env.GITHUB_ACTIONS, 'true');
  assert.equal(env.GITHUB_RUN_ATTEMPT, '1');
  record('state', { status: 'RECOVER_EXISTING_BUILD', codemagicBuildId: id, sourceCommit: source, readOnly: true });
  let lastStatus, finishedReads = 0;
  const finish = Date.now() + 65 * 60 * 1000;
  while (Date.now() < finish) {
    const result = await get(stepRoot);
    if (result?.unrecoverableStatus) throw Error('codemagic_read_rejected');
    const build = result?.data;
    if (build) {
      matchBuild(build);
      if (build.status !== lastStatus) {
        lastStatus = build.status;
        console.log(JSON.stringify({ status: lastStatus, codemagicBuildId: id, sourceCommit: source }));
      }
      if (terminal.has(lastStatus)) {
        record('terminal', { status: lastStatus, codemagicBuildId: id, sourceCommit: source });
        if (lastStatus !== 'finished') throw Error('existing_build_terminal_failed');
        const evidence = await receipts();
        if (evidence) {
          record('verified', { ...evidence, codemagicBuildId: id });
          return;
        }
        if (++finishedReads >= 12) throw Error('existing_build_receipts_unavailable');
      }
    }
    await wait(12000);
  }
  throw Error('existing_build_monitor_timeout');
}
main().catch(error => {
  record('failure', { status: 'EXISTING_BUILD_MONITOR_STOPPED',
    reason: /^[a-z_]+$/.test(error.message) ? error.message : 'recovery_verification_failed', codemagicBuildId: id, sourceCommit: source });
  process.exitCode = 1;
});
