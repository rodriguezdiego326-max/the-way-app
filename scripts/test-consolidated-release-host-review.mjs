import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, existsSync, rmSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url));
const reviewScript = 'scripts/assemble-consolidated-release-host-review.mjs';
const run = (root, out) => spawnSync(process.execPath, [join(root, reviewScript), out], { encoding: 'utf8' });
const manifestAt = out => join(out, 'consolidated-review-manifest.json');
const scratch = mkdtempSync(join(tmpdir(), 'solapath-consolidated-review-'));
const full = join(scratch, 'exact');
try {
  const result = run(repo, full);
  assert.equal(result.status, 0, result.stderr);
  const expected = JSON.parse(readFileSync(manifestAt(full), 'utf8'));
  const files = [reviewScript, 'scripts/assemble-subscription-release-host.mjs', 'scripts/assemble-subscription-release-db.mjs',
    'supabase/functions/apple-subscription-sandbox/appleRoot.ts', 'tests/subscriptions/release-host/emergency-disable.sql',
    ...expected.databaseBaseline.modules.map(m => 'tests/subscriptions/' + m.file),
    ...expected.orderedAskOverlays.map(o => o.source),
    ...expected.hostModules.map(m => {
      const name = m.path.split('/').at(-1);
      if (name === 'appleRoot.ts') return 'supabase/functions/apple-subscription-sandbox/appleRoot.ts';
      return ['index.ts', 'runtime.ts', 'notifications.ts', 'worker.ts', 'deployment-gate.ts'].includes(name)
        ? 'tests/subscriptions/release-host/' + name : 'tests/subscriptions/' + name;
    })];
  function fixture(label) {
    const root = join(scratch, label); mkdirSync(root);
    for (const path of new Set(files)) { mkdirSync(dirname(join(root, path)), { recursive: true }); copyFileSync(join(repo, path), join(root, path)); }
    return root;
  }
  test('exact package covers every direct and indirect required RPC including ordered Ask overlays', () => {
    assert.equal(expected.status, 'offline_review_only_not_approved_for_deployment');
    assert.equal(expected.productionReleaseApproved, false);
    assert.equal(expected.databaseBaseline.modules.length, 14);
    assert.equal(expected.hostModules.length, 16);
    assert.equal(expected.expectedRoutines.length, 21);
    assert.deepEqual(expected.expectedRoutines.filter(r => r.suppliedBy === 'database-ask-overlays').map(r => r.routine), ['billing_reserve_session_ask', 'billing_session_ask_allowance']);
    assert.ok(expected.expectedRoutines.some(r => r.routine === 'billing_commit_notification'));
    assert.ok(expected.expectedRoutines.some(r => r.routine === 'billing_commit_refresh'));
  });
  test('repeated independent assembly emits identical manifest bytes', () => {
    const next = join(scratch, 'exact-repeat'); assert.equal(run(repo, next).status, 0);
    assert.deepEqual(readFileSync(manifestAt(next)), readFileSync(manifestAt(full)));
  });
  test('reject existing and inside-source directories', () => {
    assert.notEqual(run(repo, full).status, 0);
    const root = fixture('source-copy'); const inside = join(root, 'must-not-create');
    assert.notEqual(run(root, inside).status, 0); assert.equal(existsSync(inside), false);
  });
  test('reject absent allowance overlay and do not emit a manifest', () => {
    const root = fixture('missing-overlay'); rmSync(join(root, 'tests/subscriptions/release-host/ask-allowance.sql'));
    const out = join(scratch, 'missing-output'); assert.notEqual(run(root, out).status, 0); assert.equal(existsSync(manifestAt(out)), false);
  });
  test('reject changed reservation revoke statement', () => {
    const root = fixture('unsafe-overlay'); const p = join(root, 'tests/subscriptions/release-host/ask-session.sql');
    const text = readFileSync(p, 'utf8'); const altered = text.replace('public.billing_reserve_ask(uuid,boolean,boolean,boolean) from public,anon,authenticated,service_role;', 'public.billing_reserve_ask(uuid,boolean,boolean,boolean) from public,anon,authenticated;');
    assert.notEqual(altered, text); writeFileSync(p, altered);
    const out = join(scratch, 'unsafe-output'); const result = run(root, out); assert.notEqual(result.status, 0); assert.match(result.stderr, /unbound_reservation_grant_not_closed/); assert.equal(existsSync(manifestAt(out)), false);
  });
  test('reject a changed production project gate', () => {
    const root = fixture('wrong-gate'); const p = join(root, 'tests/subscriptions/release-host/deployment-gate.ts');
    const text = readFileSync(p, 'utf8'); writeFileSync(p, text.replace('actual!==expected', 'actual===expected'));
    const out = join(scratch, 'gate-output'); const result = run(root, out); assert.notEqual(result.status, 0); assert.match(result.stderr, /reviewed_production_gate_contract_changed/); assert.equal(existsSync(manifestAt(out)), false);
  });
} finally {
  // Node top-level test callbacks complete synchronously in the default runner;
  // defer scratch cleanup until the runner has executed every registered case.
}
test.after(() => rmSync(scratch, { recursive: true, force: true }));
