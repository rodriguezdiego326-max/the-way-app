import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync, symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {test} from 'node:test';
import ts from 'typescript';
import {assembleStagingHost, buildStagingHost, transformStagingEntrypoint} from './assemble-subscription-staging-host.mjs';

const load = async path => import('data:text/javascript;base64,' + Buffer.from(ts.transpileModule(
  readFileSync(new URL(path, import.meta.url), 'utf8'),
  {compilerOptions: {module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022}},
).outputText).toString('base64'));
const {createStagingEnvironment, stagingOrigin, disabledFlags} = await load('../tests/subscriptions/staging-host/staging-lock.ts');
const {releaseEnabled} = await load('../tests/subscriptions/release-host/deployment-gate.ts');
const hash = value => createHash('sha256').update(value).digest('hex');

test('staging identity mismatch stops after only the provider identity read', () => {
  for (const url of [undefined, 'https://tmdozaxdvammarxsxjai.supabase.co', stagingOrigin + '/',
    'http://axlfbhiedcrefyffmfvs.supabase.co', stagingOrigin + '?extra=true']) {
    const reads = [];
    assert.throws(() => createStagingEnvironment({get: name => { reads.push(name); return url; }}), /staging_project_mismatch/);
    assert.deepEqual(reads, ['SUPABASE_URL']);
  }
});

test('read-only adapter pins all four flags OFF and delegates only unrelated reads', async () => {
  const values = new Map(disabledFlags.map(flag => [flag, 'true']));
  values.set('SUPABASE_URL', stagingOrigin);
  values.set('SOLAPATH_BILLING_EXPECTED_PROJECT_URL', 'https://tmdozaxdvammarxsxjai.supabase.co');
  values.set('SUPABASE_ANON_KEY', 'synthetic-anonymous-value');
  const reads = [];
  const adapter = createStagingEnvironment({get(name) { reads.push(name); return values.get(name); }});
  assert.equal(Object.isFrozen(adapter), true);
  assert.equal(Object.isFrozen(disabledFlags), true);
  assert.deepEqual(Object.keys(adapter), ['get']);
  assert.throws(() => { adapter.get = () => 'true'; }, TypeError);
  assert.throws(() => { disabledFlags.pop(); }, TypeError);
  for (const flag of disabledFlags) {
    assert.equal(adapter.get(flag), 'false');
    assert.equal(values.get(flag), 'true');
  }
  values.set('SUPABASE_URL', 'https://tmdozaxdvammarxsxjai.supabase.co');
  assert.equal(adapter.get('SUPABASE_URL'), stagingOrigin);
  assert.equal(adapter.get('SOLAPATH_BILLING_EXPECTED_PROJECT_URL'), stagingOrigin);
  assert.deepEqual(reads, ['SUPABASE_URL']);
  assert.equal(adapter.get('SUPABASE_ANON_KEY'), 'synthetic-anonymous-value');
  assert.equal(adapter.get('ABSENT'), undefined);
  assert.deepEqual(reads, ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'ABSENT']);
  let databaseReads = 0;
  assert.equal(await releaseEnabled({
    billingEnabled: adapter.get('SOLAPATH_PRODUCTION_BILLING_ENABLED'),
    releaseApproved: adapter.get('SOLAPATH_BILLING_RELEASE_APPROVED'),
    projectUrl: adapter.get('SUPABASE_URL'),
    expectedProjectUrl: adapter.get('SOLAPATH_BILLING_EXPECTED_PROJECT_URL'),
  }, async () => { databaseReads++; return true; }), false);
  assert.equal(databaseReads, 0);
});

test('adapter works when environment writes are unsupported and never calls them', () => {
  let writes = 0;
  const adapter = createStagingEnvironment({
    get: name => name === 'SUPABASE_URL' ? stagingOrigin : 'true',
    set: () => { writes++; throw new Error('NotSupported'); },
  });
  for (const flag of disabledFlags) assert.equal(adapter.get(flag), 'false');
  assert.equal(writes, 0);
});

test('staged candidate transform is explicit, gate is byte-identical, and package stays JWT protected', () => {
  const {files, manifest} = buildStagingHost();
  const source = readFileSync(new URL('../tests/subscriptions/release-host/index.ts', import.meta.url), 'utf8');
  const transformed = files.get('candidate/index.ts').toString();
  assert.equal(transformed, transformStagingEntrypoint(source));
  assert.equal((transformed.match(/stagingEnvironment\.get\(/g) ?? []).length, 9);
  assert.equal(transformed.includes('Deno.env.get('), false);
  assert.ok(transformed.indexOf('const stagingEnvironment=createStagingEnvironment(Deno.env);') < transformed.indexOf('const admin=createClient('));
  assert.equal(manifest.stagingEntrypointTransform.environmentReadReplacements, 9);
  assert.equal(manifest.stagingEntrypointTransform.sourceSha256, hash(source));
  assert.equal(manifest.stagingEntrypointTransform.outputSha256, hash(transformed));
  assert.equal(manifest.stagingEntrypointTransform.releaseCandidateSourceModified, false);
  assert.deepEqual(files.get('candidate/deployment-gate.ts'), readFileSync(new URL('../tests/subscriptions/release-host/deployment-gate.ts', import.meta.url)));
  assert.equal(files.has('candidate/worker.ts'), false);
  assert.equal(files.has('candidate/notifications.ts'), false);
  assert.equal(manifest.verifyJwt, true);
  assert.equal(manifest.projectRef, 'axlfbhiedcrefyffmfvs');
  assert.equal(manifest.entrypoint, 'index.ts');
  assert.equal(manifest.dependencyLock.frozen, true);
  assert.equal(manifest.dependencyLock.sha256, hash(files.get('deno.lock')));
  assert.deepEqual(JSON.parse(files.get('deno.json')).lock, {path: './deno.lock', frozen: true});
  const entry = files.get('index.ts').toString();
  assert.ok(entry.indexOf('createStagingEnvironment(Deno.env)') < entry.indexOf("await import('./candidate/index.ts')"));
  for (const file of manifest.files) {
    assert.equal(file.sha256, hash(files.get(file.path)));
    assert.equal(file.bytes, files.get(file.path).length);
  }
});

test('staged entrypoint transformation rejects changed configuration or unreviewed environment access', () => {
  const source = readFileSync(new URL('../tests/subscriptions/release-host/index.ts', import.meta.url), 'utf8');
  for (const changed of [
    source.replace('const url=', 'const changedUrl='),
    source + "\nDeno.env.get('EXTRA');\n",
    source + "\nDeno.env.set('EXTRA','true');\n",
    source + '\nconst stagingEnvironment={};\n',
  ]) assert.throws(() => transformStagingEntrypoint(changed), /staging_entrypoint_source_contract_changed/);
});

test('direct staged candidate entrypoint checks identity before client initialization with offline dependency stubs', async () => {
  const {files} = buildStagingHost();
  const source = files.get('candidate/index.ts').toString().replace(/^import[^\r\n]*\r?\n/gm, '');
  const compiled = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022}}).outputText;
  const run = new Function('Deno', 'createStagingEnvironment', 'createClient', 'makeAuthenticatedSubscriptionHandler',
    'releaseEnabled', 'createAppleServerAdapter', 'Buffer', compiled);
  let clients = 0, listeners = 0, rpcReads = 0, deps;
  const client = () => { clients++; return {rpc: () => { rpcReads++; throw new Error('network forbidden in offline fixture'); }}; };
  const handler = value => { deps = value; return () => undefined; };
  const apple = () => { throw new Error('Apple forbidden in offline fixture'); };
  const env = {get: name => name === 'SUPABASE_URL' ? stagingOrigin : 'true'};
  assert.throws(() => run({env: {get: () => undefined}, serve: () => { listeners++; }},
    createStagingEnvironment, client, handler, releaseEnabled, apple, Buffer), /staging_project_mismatch/);
  assert.equal(clients, 0);
  assert.equal(listeners, 0);
  run({env, serve: () => { listeners++; }}, createStagingEnvironment, client, handler, releaseEnabled, apple, Buffer);
  assert.equal(clients, 1);
  assert.equal(listeners, 1);
  assert.equal(await deps.enabled(), false);
  assert.equal(rpcReads, 0);
});

test('assembly is deterministic and refuses existing, repository and symlink destinations', () => {
  const temporary = mkdtempSync(resolve(tmpdir(), 'solapath-staging-host-'));
  try {
    const first = assembleStagingHost(resolve(temporary, 'first'));
    const second = assembleStagingHost(resolve(temporary, 'second'));
    assert.deepEqual(first, second);
    for (const item of first.files) {
      assert.deepEqual(readFileSync(resolve(temporary, 'first', item.path)), readFileSync(resolve(temporary, 'second', item.path)));
    }
    assert.throws(() => assembleStagingHost(resolve(temporary, 'first')), /must_not_exist/);
    assert.throws(() => assembleStagingHost(resolve('tests/staging-host-output')), /outside_repository/);
    assert.throws(() => assembleStagingHost('relative-output'), /absolute_external/);
    symlinkSync(resolve(temporary, 'first'), resolve(temporary, 'link'));
    assert.throws(() => assembleStagingHost(resolve(temporary, 'link', 'child')), /ancestor_must_not_be_symlink/);
  } finally {
    rmSync(temporary, {recursive: true, force: true});
  }
});
