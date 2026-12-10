import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync, symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {test} from 'node:test';
import ts from 'typescript';
import {assembleStagingHost, buildStagingHost} from './assemble-subscription-staging-host.mjs';

const load = async path => import('data:text/javascript;base64,' + Buffer.from(ts.transpileModule(
  readFileSync(new URL(path, import.meta.url), 'utf8'),
  {compilerOptions: {module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022}},
).outputText).toString('base64'));
const {lockStagingEnvironment, stagingOrigin, disabledFlags} = await load('../tests/subscriptions/staging-host/staging-lock.ts');
const {releaseEnabled} = await load('../tests/subscriptions/release-host/deployment-gate.ts');
const hash = value => createHash('sha256').update(value).digest('hex');

test('staging identity mismatch stops before any configuration writes', () => {
  for (const url of [undefined, 'https://tmdozaxdvammarxsxjai.supabase.co', stagingOrigin + '/',
    'http://ovtkhdsvbkvqjbkujrqw.supabase.co', stagingOrigin + '?extra=true']) {
    let writes = 0;
    assert.throws(() => lockStagingEnvironment({get: () => url, set: () => { writes++; }}), /staging_project_mismatch/);
    assert.equal(writes, 0);
  }
});

test('all four flags are explicitly OFF even if surrounding configuration requests activation', async () => {
  const values = new Map(disabledFlags.map(flag => [flag, 'true']));
  values.set('SUPABASE_URL', stagingOrigin);
  values.set('SOLAPATH_BILLING_EXPECTED_PROJECT_URL', 'https://tmdozaxdvammarxsxjai.supabase.co');
  lockStagingEnvironment({get: name => values.get(name), set: (name, value) => values.set(name, value)});
  for (const flag of disabledFlags) assert.equal(values.get(flag), 'false');
  assert.equal(values.get('SOLAPATH_BILLING_EXPECTED_PROJECT_URL'), stagingOrigin);
  let databaseReads = 0;
  assert.equal(await releaseEnabled({
    billingEnabled: values.get('SOLAPATH_PRODUCTION_BILLING_ENABLED'),
    releaseApproved: values.get('SOLAPATH_BILLING_RELEASE_APPROVED'),
    projectUrl: values.get('SUPABASE_URL'),
    expectedProjectUrl: values.get('SOLAPATH_BILLING_EXPECTED_PROJECT_URL'),
  }, async () => { databaseReads++; return true; }), false);
  assert.equal(databaseReads, 0);
});

test('an environment that cannot establish OFF values fails closed', () => {
  assert.throws(() => lockStagingEnvironment({get: name => name === 'SUPABASE_URL' ? stagingOrigin : undefined, set: () => {}}), /staging_off_configuration_failed/);
});

test('candidate entrypoint and gate are byte-identical, with only one public staging entrypoint', () => {
  const {files, manifest} = buildStagingHost();
  for (const name of ['index.ts', 'deployment-gate.ts']) {
    assert.deepEqual(files.get('candidate/' + name), readFileSync(new URL('../tests/subscriptions/release-host/' + name, import.meta.url)));
  }
  assert.equal(files.has('candidate/worker.ts'), false);
  assert.equal(files.has('candidate/notifications.ts'), false);
  assert.equal(manifest.verifyJwt, true);
  assert.equal(manifest.projectRef, 'ovtkhdsvbkvqjbkujrqw');
  assert.equal(manifest.entrypoint, 'index.ts');
  assert.equal(manifest.dependencyLock.frozen, true);
  assert.equal(manifest.dependencyLock.sha256, hash(files.get('deno.lock')));
  assert.deepEqual(JSON.parse(files.get('deno.json')).lock, {path: './deno.lock', frozen: true});
  const entry = files.get('index.ts').toString();
  assert.ok(entry.indexOf('lockStagingEnvironment(Deno.env)') < entry.indexOf("await import('./candidate/index.ts')"));
  for (const file of manifest.files) {
    assert.equal(file.sha256, hash(files.get(file.path)));
    assert.equal(file.bytes, files.get(file.path).length);
  }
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
