import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {prepareExportInstall} from './prepare-staging-export-install.mjs';
import {openFixture} from '../tests/subscriptions/isolated-ledger-fixture.mjs';
import {compareInstallation} from '../tests/subscriptions/staging-export/verify-installation.mjs';
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const at = '2026-12-12T04:40:00.000Z', now = Date.parse(at);
function fixture() {
  const saved = JSON.parse(read('tests/subscriptions/evidence/A17-SCHEMA-PREFLIGHT-2026-12-11.json'));
  return {project: {id: 'axlfbhiedcrefyffmfvs', name: 'SOLAPATH Staging V2', status: 'ACTIVE_HEALTHY', database: {postgres_engine: '17'}},
    catalog: {...JSON.parse(read('tests/subscriptions/evidence/A17-V2-CATALOG-2026-12-11.json')), observed_at_utc: at},
    readiness: {...saved.readiness, counts: {...saved.readiness.counts, app_admins: 0}, installer: 'postgres', observed_at_utc: at},
    apiSettings: {project: 'axlfbhiedcrefyffmfvs', exposedSchemas: ['public', 'graphql_public'], privateSchemaExposed: false, billingSchemaExposed: false, observedAtUtc: at},
    sourceCommit: 'c81309cc837702c221d0ff3dc4dfb475f48382c3', now};
}
test('management payload preserves the reviewed body without a nested transaction', () => {
  const a = prepareExportInstall(fixture()), b = prepareExportInstall(fixture());
  assert.deepEqual(a, b); assert.equal(a.project_id, 'axlfbhiedcrefyffmfvs');
  assert.equal(a.identity.automaticApply, false); assert.equal(a.identity.providerTransactionRequired, true);
  assert.match(a.query, /SET LOCAL solapath.staging_project/); assert.doesNotMatch(a.query, /^COMMIT;$/m);
});
for (const [name, patch] of [
  ['production target', x => { x.project.id = 'tmdozaxdvammarxsxjai'; }],
  ['retired staging', x => { x.project.id = 'ovtkhdsvbkvqjbkujrqw'; }],
  ['project not healthy', x => { x.project.status = 'COMING_UP'; }],
  ['unreviewed source', x => { x.sourceCommit = '0'.repeat(40); }],
  ['stale metadata', x => { x.now += 900001; }],
  ['future observation', x => { x.now--; }],
  ['private schema exposure', x => { x.apiSettings.exposedSchemas.push('private'); }],
  ['wrong settings target', x => { x.apiSettings.project = 'tmdozaxdvammarxsxjai'; }],
  ['catalog drift', x => { x.catalog.tables[0].rls = false; }],
  ['authority drift', x => { x.readiness.functions[0].body_sha256 = '0'.repeat(64); }],
  ['populated accounts', x => { x.readiness.counts.users = 1; }],
  ['billing enabled', x => { x.readiness.controls.billing = true; }],
  ['background jobs', x => { x.readiness.cron_present = true; }],
  ['custom trigger', x => { x.readiness.custom_auth_profile_triggers = 1; }],
]) test(name + ' blocks installation preparation', () => { const x = fixture(); patch(x); assert.throws(() => prepareExportInstall(x)); });
test('provider-style transaction includes SQL and ledger write atomically', async () => {
  const db = await openFixture(), request = prepareExportInstall(fixture());
  try {
    await db.exec('CREATE SCHEMA migration_test; CREATE TABLE migration_test.ledger(version text PRIMARY KEY, query text NOT NULL);');
    for (const failure of ['after_sql', 'ledger_conflict']) {
      if (failure === 'ledger_conflict') await db.query('INSERT INTO migration_test.ledger VALUES($1,$2)', ['v1', 'existing']);
      await assert.rejects(db.transaction(async tx => {
        await tx.exec(request.query);
        if (failure === 'after_sql') throw Error('synthetic_late_failure');
        await tx.query('INSERT INTO migration_test.ledger VALUES($1,$2)', ['v1', request.query]);
      }));
      assert.equal((await db.query("SELECT to_regclass('public.memories') AS t")).rows[0].t, null);
      assert.equal((await db.query("SELECT to_regprocedure('private.staging_export_actor()') AS f")).rows[0].f, null);
    }
    await db.transaction(async tx => { await tx.exec(request.query); await tx.query('INSERT INTO migration_test.ledger VALUES($1,$2)', ['v2', request.query]); });
    assert.equal((await db.query('SELECT query FROM migration_test.ledger WHERE version=$1', ['v2'])).rows[0].query, request.query);
    assert.equal((await db.query("SELECT count(*)::int n FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r'")).rows[0].n, 25);
  } finally { await db.close(); }
});

test('nine supporting indexes cover all new foreign keys without changing catalog grants or policies', async () => {
  const db = await openFixture(), request = prepareExportInstall(fixture());
  const source = read('tests/subscriptions/staging-export/supporting-indexes.sql');
  const settings = "SET LOCAL solapath.staging_project='axlfbhiedcrefyffmfvs';SET LOCAL solapath.staging_purpose='a17-export-indexes-v1';";
  const query = read('tests/subscriptions/staging-export/catalog-query.sql');
  try {
    await db.transaction(tx => tx.exec(request.query));
    const before = (await db.query(query)).rows[0].inventory.tables;
    for (const prefix of ['', settings.replace('axlfbhiedcrefyffmfvs', 'tmdozaxdvammarxsxjai')]) {
      await assert.rejects(db.transaction(tx => tx.exec(prefix + source)), /a17_index_staging_preflight_failed/);
    }
    await assert.rejects(db.transaction(tx => tx.exec(settings + source + "DO $$ BEGIN RAISE EXCEPTION 'late_index_failure'; END $$;")), /late_index_failure/);
    assert.equal((await db.query("SELECT to_regclass('public.a17_walks_owner') AS i")).rows[0].i, null);
    await db.transaction(tx => tx.exec(settings + source));
    assert.deepEqual((await db.query(query)).rows[0].inventory.tables, before);
    assert.equal((source.match(/CREATE INDEX /g) ?? []).length, 9);
    await assert.rejects(db.transaction(tx => tx.exec(settings + source)), {code: '42P07'});
  } finally { await db.close(); }
});

test('independent hosted metadata matches local SQL with only documented NOT NULL metadata normalization', async () => {
  const db = await openFixture();
  try {
    await db.transaction(tx => tx.exec(prepareExportInstall(fixture()).query));
    await db.transaction(tx => tx.exec("SET LOCAL solapath.staging_project='axlfbhiedcrefyffmfvs';SET LOCAL solapath.staging_purpose='a17-export-indexes-v1';" + read('tests/subscriptions/staging-export/supporting-indexes.sql')));
    const local = {version: (await db.query('SHOW server_version')).rows[0].server_version,
      catalog: (await db.query(read('tests/subscriptions/staging-export/catalog-query.sql'))).rows[0].inventory,
      inspection: (await db.query(read('tests/subscriptions/staging-export/installed-detail-query.sql'))).rows[0].inspection};
    const hosted = JSON.parse(read('tests/subscriptions/evidence/A17-INSTALLED-CATALOG-2026-12-11.json'));
    assert.equal(compareInstallation(local, hosted).status, 'INSTALLED_METADATA_MATCH');
    for (const change of [
      x => { x.catalog.tables[0].rls = !x.catalog.tables[0].rls; },
      x => { x.catalog.tables[0].columns[0].nullable = !x.catalog.tables[0].columns[0].nullable; },
      x => { x.inspection.counts.memories = 1; },
      x => { x.inspection.constraints.pop(); },
      x => { x.inspection.constraints[0].definition += ' NOT VALID'; },
      x => { x.inspection.indexes.pop(); },
      x => { x.inspection.unindexed_new_foreign_keys = []; },
      x => { x.version = '19.0'; },
    ]) { const changed = structuredClone(hosted); change(changed); assert.throws(() => compareInstallation(local, changed)); }
    const changed = structuredClone(local);
    changed.inspection.constraints = changed.inspection.constraints.filter(c => !c.definition.startsWith('NOT NULL '));
    assert.throws(() => compareInstallation(changed, hosted));
  } finally { await db.close(); }
});
