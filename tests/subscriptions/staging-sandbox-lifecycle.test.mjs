import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after, test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {PGlite} from '@electric-sql/pglite';
import {build} from 'esbuild';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const output = mkdtempSync(join(tmpdir(), 'solapath-sandbox-lifecycle-'));
const db = new PGlite();
after(async () => {
  await db.close();
  rmSync(output, {recursive: true, force: true});
});

execFileSync(process.execPath, [
  fileURLToPath(new URL('../../scripts/assemble-sandbox-lifecycle-staging.mjs', import.meta.url)), output,
]);
const bundle = await build({
  entryPoints: [join(output, 'production-notification-http.ts'), join(output, 'staging-lock.ts')],
  outdir: join(output, 'tests'),
  bundle: true, write: false, format: 'esm', platform: 'node',
});
async function load(name) {
  const compiled = bundle.outputFiles.find(file => file.path.endsWith('/' + name + '.js'));
  return import('data:text/javascript;base64,' + Buffer.from(compiled.contents).toString('base64'));
}
const {makeSandboxNotificationHandler} = await load('production-notification-http');
const {createStagingEnvironment, stagingOrigin} = await load('staging-lock');

await db.exec('create role anon; create role authenticated; create role service_role;');
for (const file of [
  'entitlement-storage.sql', 'notification-inbox.sql', 'purchase-ownership-binding.sql',
  'authenticated-subscription-api.sql', 'staging-sandbox-lifecycle/record.sql',
]) await db.exec(read('./' + file));

const bundleId = 'com.rfgforge.solapath';
const now = Date.now();
const notificationId = n => 'bc60bd46-25f0-4baa-abe0-' + String(n).padStart(12, '0');
const request = body => new Request('https://offline.invalid', {
  method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body),
});

async function queryAs(role, sql, params = []) {
  await db.exec('set role ' + role);
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec('reset role');
  }
}

async function write(event, role = 'service_role') {
  const {rows} = await queryAs(role, 'select public.billing_record_sandbox_lifecycle($1,$2,$3,$4,$5,$6,$7) result', [
    event.notificationId, event.payloadHash, new Date(event.signedAtMs).toISOString(),
    event.notificationType, event.kind, event.originalTransactionId ?? null, event.transactionId ?? null,
  ]);
  return rows[0].result;
}

function fixture({id = 1, notificationType = 'DID_RENEW', outer = {}, inner = {}, record = write} = {}) {
  const calls = [];
  const event = {
    version: '2.0', notificationUUID: notificationId(id), notificationType, signedDate: now,
    data: {
      bundleId, environment: 'Sandbox', appAppleId: 6803636196,
      ...(notificationType === 'TEST' ? {} : {signedTransactionInfo: 'fixture.inner.signature'}),
    },
    ...outer,
  };
  const verifier = {
    async verifyAndDecodeNotification(jws) {
      calls.push('outer');
      assert.match(jws, /^fixture\.outer[0-9]+\.signature$/);
      return event;
    },
    async verifyAndDecodeTransaction(jws) {
      calls.push('inner');
      assert.equal(jws, 'fixture.inner.signature');
      return {
        bundleId, environment: 'Sandbox', type: 'Auto-Renewable Subscription',
        inAppOwnershipType: 'PURCHASED', productId: bundleId + '.plus.monthly', signedDate: now,
        originalTransactionId: '10001', transactionId: String(10001 + id),
        ...inner,
      };
    },
  };
  const handle = makeSandboxNotificationHandler({
    verifier: () => verifier,
    record: async event => {
      calls.push('write');
      return record(event);
    },
  });
  return {handle, calls, request: () => request({signedPayload: 'fixture.outer' + id + '.signature'})};
}

test('assembled entrypoint is pinned to staging and reuses the qualified Apple verifier', async () => {
  assert.equal(stagingOrigin, 'https://axlfbhiedcrefyffmfvs.supabase.co');
  assert.throws(() => createStagingEnvironment({get: () => 'https://tmdozaxdvammarxsxjai.supabase.co'}), /staging_project_mismatch/);
  const source = readFileSync(join(output, 'index.ts'), 'utf8');
  assert.match(source, /new SignedDataVerifier\(\[root\], true, Environment\.SANDBOX,/);
  assert.match(source, /db\.rpc\('billing_record_sandbox_lifecycle'/);
  assert.doesNotMatch(source, /Environment\.PRODUCTION|setEnv|entitlement/i);
  assert.equal(readFileSync(join(output, 'apple-verifier.mjs'), 'utf8'), read('./hosted-sandbox/apple-verifier.mjs'));
  await build({
    entryPoints: [join(output, 'index.ts')], format: 'esm', platform: 'node',
    bundle: true, write: false, external: ['npm:*'],
  });
});

test('signed checkout, renewal, cancellation and expiry share a sandbox chain; TEST stores a receipt only', async () => {
  const types = ['SUBSCRIBED', 'DID_RENEW', 'DID_CHANGE_RENEWAL_STATUS', 'EXPIRED', 'TEST'];
  for (const [index, notificationType] of types.entries()) {
    const f = fixture({id: index + 1, notificationType});
    assert.equal((await f.handle(f.request())).status, 200);
    assert.equal((await f.handle(f.request())).status, 200);
    const actions = notificationType === 'TEST' ? ['outer', 'write'] : ['outer', 'inner', 'write'];
    assert.deepEqual(f.calls, [...actions, ...actions]);
  }
  const {rows} = await db.query(`
    select environment, notification_type, state, original_transaction_id
    from billing_candidate.notification_inbox order by notification_id
  `);
  assert.deepEqual(rows.map(row => row.notification_type), types);
  assert.ok(rows.every(row => row.environment === 'Sandbox'));
  assert.ok(rows.slice(0, 4).every(row => row.state === 'queued' && row.original_transaction_id === '10001'));
  assert.equal(rows[4].state, 'recorded');
  assert.equal(rows[4].original_transaction_id, null);
  const counts = (await db.query(`
    select (select count(*)::int from billing_candidate.lineages) as lineages,
           (select count(*)::int from billing_candidate.observations) as observations
  `)).rows[0];
  assert.deepEqual(counts, {lineages: 0, observations: 0});
  assert.equal((await db.query("select * from billing_candidate.claim_notification('Production')")).rows.length, 0);
});

test('wrong app or environment and missing nested proof never reach the writer', async () => {
  for (const change of [
    {outer: {data: {bundleId, environment: 'Production', appAppleId: 6803636196}}},
    {outer: {data: {bundleId: 'other.app', environment: 'Sandbox', appAppleId: 6803636196}}},
    {outer: {data: {bundleId, environment: 'Sandbox', appAppleId: 1}}},
    {outer: {data: {bundleId, environment: 'Sandbox', appAppleId: 6803636196}}},
    {inner: {environment: 'Production'}},
  ]) {
    const f = fixture(change);
    assert.equal((await f.handle(f.request())).status, 400);
    assert.ok(!f.calls.includes('write'));
  }
});

test('no successful response without durable persistence', async () => {
  for (const record of [async () => 'conflict', async () => 'unknown', async () => { throw new Error('storage'); }]) {
    const f = fixture({record});
    assert.equal((await f.handle(f.request())).status, 503);
  }
  await db.exec('update billing_candidate.purchase_binding_config set enabled=true');
  try {
    const f = fixture({id: 10});
    assert.equal((await f.handle(f.request())).status, 503);
    assert.equal((await db.query('select 1 from billing_candidate.notification_inbox where notification_id=$1', [notificationId(10)])).rows.length, 0);
  } finally {
    await db.exec('update billing_candidate.purchase_binding_config set enabled=false');
  }
});

test('ordinary roles cannot call the bridge and the service role cannot read the inbox', async () => {
  const event = {
    notificationId: notificationId(11), payloadHash: 'a'.repeat(64), signedAtMs: now,
    notificationType: 'TEST', kind: 'test',
  };
  for (const role of ['anon', 'authenticated']) {
    await assert.rejects(write(event, role), /permission denied/);
  }
  await assert.rejects(queryAs('service_role', 'select * from billing_candidate.notification_inbox'), /permission denied/);
});

test('rejects invalid or oversized requests before verification', async () => {
  const f = fixture();
  assert.equal((await f.handle(new Request('https://offline.invalid'))).status, 405);
  assert.equal((await f.handle(new Request('https://offline.invalid', {method: 'POST', body: 'invalid'}))).status, 415);
  assert.equal((await f.handle(request({signedPayload: 'invalid'}))).status, 400);
  assert.equal((await f.handle(request({signedPayload: 'a'.repeat(68000)}))).status, 413);
  assert.deepEqual(f.calls, []);
});
