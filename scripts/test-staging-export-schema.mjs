import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, rmSync, statSync, writeFileSync, readdirSync, symlinkSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildExportSchema, packageExportSchema, authorityQuery} from './assemble-staging-export-schema.mjs';
import {exportFields} from './privacy-data-inventory.mjs';
import {openFixture, sha256} from '../tests/subscriptions/isolated-ledger-fixture.mjs';
import {actors, session, recordId, seedExportFixture, asActor, sqlExportAdapter, CANARY} from '../tests/subscriptions/staging-export/sql-fixture.mjs';
import {id, ownership, TABLES, loadExporter} from '../tests/subscriptions/data-export-fixture.mjs';

const candidate = buildExportSchema();
const target = "SET LOCAL solapath.staging_project='axlfbhiedcrefyffmfvs';SET LOCAL solapath.staging_purpose='a17-export-v1';";
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const catalog = read('tests/subscriptions/staging-export/catalog-query.sql');
const baseline = JSON.parse(read('tests/subscriptions/evidence/A17-V2-CATALOG-2026-12-11.json')).tables;
const lock = JSON.parse(read('tests/subscriptions/staging-export/schema-source-lock.json'));
const [A, B, C] = actors;
async function rollback(db, fn) {
  const sentinel = new Error('test_rollback');
  try { await db.transaction(async tx => { await fn(tx); throw sentinel; }); }
  catch (e) { if (e !== sentinel) throw e; }
}
async function unchanged(db) {
  assert.deepEqual((await db.query(catalog)).rows[0].inventory.tables, baseline);
  assert.equal((await db.query("SELECT to_regprocedure('private.staging_export_actor()') AS f")).rows[0].f, null);
}

test('source-locked schema assembly is deterministic and adds only the reviewed subset', () => {
  assert.equal(candidate.sql, buildExportSchema().sql);
  assert.equal(sha256(candidate.sql), candidate.manifest.sqlSha256);
  assert.equal(candidate.manifest.selectedSourceStatements, 79);
  assert.equal(candidate.tables.length, 19);
  assert.equal(candidate.exportTables.length, 16);
  assert.match(candidate.sql, /^BEGIN;/); assert.match(candidate.sql, /COMMIT;\n$/);
  assert.doesNotMatch(candidate.sql, /CREATE TABLE IF NOT EXISTS|CREATE OR REPLACE FUNCTION|delete_account_data|\b(?:INSERT INTO|UPDATE public\.|DELETE FROM|CREATE TRIGGER|CREATE EXTENSION)\b/i);
  assert.equal(candidate.manifest.fullA17Pass, false);
  assert.equal(candidate.manifest.hostedApplied, false);
});

test('source and historical migration drift block assembly', () => {
  for (const path of ['tests/subscriptions/staging-export/schema-source-lock.json', ...lock.sourceInputs.map(x => x.path), lock.familySource.path]) {
    assert.throws(() => buildExportSchema({read: p => read(p) + (p === path ? '\n-- drift' : '')}));
  }
  const historical = JSON.parse(read('tests/subscriptions/deletion-extension-source.json')).sources[0][0];
  assert.throws(() => buildExportSchema({read: p => read(p) + (p === 'supabase/migrations/' + historical ? '\n-- drift' : '')}));
});

test('packager writes private, reproducible files outside the repository and never applies SQL', () => {
  const dir = mkdtempSync(join(tmpdir(), 'a17-schema-'));
  try {
    const manifest = packageExportSchema(dir);
    assert.equal(readFileSync(join(dir, 'a17-staging-schema.sql'), 'utf8'), candidate.sql);
    assert.equal(statSync(join(dir, 'a17-staging-schema.sql')).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'a17-staging-schema-manifest.json'))), manifest);
    assert.throws(() => packageExportSchema(dir));
    assert.throws(() => packageExportSchema(process.cwd()));
    assert.throws(() => packageExportSchema('relative-directory'));
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('nonempty outputs and symlinked directories are refused before any package write', () => {
  const dir = mkdtempSync(join(tmpdir(), 'a17-schema-existing-'));
  try {
    writeFileSync(join(dir, 'keep'), 'synthetic');
    assert.throws(() => packageExportSchema(dir));
    assert.deepEqual(readdirSync(dir), ['keep']);
    const link = dir + '-link';
    try { symlinkSync(dir, link); assert.throws(() => packageExportSchema(link)); }
    finally { rmSync(link, {force: true}); }
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test('CLI failure prints only its fixed classification without raw diagnostics', () => {
  const result = spawnSync(process.execPath, ['--no-warnings', 'scripts/assemble-staging-export-schema.mjs', '/A17_PRIVATE_SYNTHETIC_PATH'], {encoding: 'utf8'});
  assert.equal(result.status, 1); assert.equal(result.stdout, '');
  assert.equal(result.stderr.trim(), 'staging_export_schema_blocked');
});

test('PostgreSQL install guards and atomic rollback', async t => {
  const db = await openFixture();
  try {
    await t.test('local baseline and raw authority-function bodies match observed staging metadata', async () => {
      await unchanged(db);
      assert.deepEqual((await db.query(authorityQuery(lock.authorityFunctions.map(f => f.signature)))).rows[0].functions, lock.authorityFunctions);
    });
    for (const [name, setup, settings] of [
      ['missing project assertion', '', "SET LOCAL solapath.staging_purpose='a17-export-v1';"],
      ['production project assertion', '', target.replace('axlfbhiedcrefyffmfvs', 'tmdozaxdvammarxsxjai')],
      ['retired staging assertion', '', target.replace('axlfbhiedcrefyffmfvs', 'ovtkhdsvbkvqjbkujrqw')],
      ['wrong purpose', '', target.replace('a17-export-v1', 'other')],
      ['untrusted installer role', 'SET LOCAL ROLE authenticated;', target],
      ['RLS drift', 'ALTER TABLE public.profiles DISABLE ROW LEVEL SECURITY;', target],
      ['unexpected grant', 'GRANT SELECT ON public.profiles TO anon;', target],
      ['column drift', 'ALTER TABLE public.profiles ADD COLUMN unexpected text;', target],
      ['existing target relation', 'CREATE TABLE public.memories(id uuid);', target],
      ['existing helper', 'CREATE FUNCTION private.staging_export_actor() RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;', target],
      ['existing helper overload', 'CREATE FUNCTION private.staging_export_actor(uuid) RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;', target],
      ['authority body drift', 'CREATE OR REPLACE FUNCTION private.billing_require_active_actor() RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;', target],
      ['authority execute drift', 'GRANT EXECUTE ON FUNCTION private.billing_require_active_actor() TO authenticated;', target],
      ['unsafe helper search path', 'ALTER FUNCTION private.billing_require_active_actor() SET search_path=public;', target],
      ['nonempty account inventory', `INSERT INTO auth.users(id) VALUES('${A}');`, target],
      ['billing enabled', 'UPDATE billing_candidate.purchase_binding_config SET enabled=true;', target],
      ['grace enabled', 'UPDATE billing_candidate.grace_config SET enabled=true;', target],
      ['features enabled', 'UPDATE billing_candidate.feature_enforcement_config SET enabled=true;', target],
      ['missing config row', 'DELETE FROM billing_candidate.grace_config;', target],
      ['untrusted schema CREATE', 'GRANT CREATE ON SCHEMA public TO authenticated;', target],
      ['background job catalog', 'CREATE SCHEMA cron;CREATE TABLE cron.job(id int);', target],
      ['custom profile trigger', `CREATE FUNCTION private.a17_test_trigger() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW;END $$;
        CREATE TRIGGER a17_test_trigger BEFORE INSERT ON public.profiles FOR EACH ROW EXECUTE FUNCTION private.a17_test_trigger();`, target],
    ]) await t.test(name + ' refuses installation without partial objects', async () => {
      await assert.rejects(db.transaction(async tx => { await tx.exec(setup + settings + candidate.body); }), e => /a17_/.test(e.message));
      await unchanged(db);
    });
    await t.test('a late failure rolls back all 19 tables and the helper', async () => {
      await assert.rejects(db.transaction(tx => tx.exec(target + candidate.body + "DO $$ BEGIN RAISE EXCEPTION 'test_late_failure'; END $$;")), /test_late_failure/);
      await unchanged(db);
    });
    await t.test('all 233 export fields exist, policies are read-only, and the previous 24 relations are unchanged', async () => {
      await rollback(db, async tx => {
        await tx.exec(target + candidate.body);
        const current = (await tx.query(catalog)).rows[0].inventory.tables;
        assert.equal(current.length, 43);
        assert.deepEqual(current.filter(t => !(t.schema === 'public' && candidate.tables.includes(t.table))), baseline);
        let fields = 0;
        for (const [category, columns] of Object.entries(exportFields())) {
          const table = current.find(t => t.schema === 'public' && t.table === (category === 'profile' ? 'profiles' : category));
          for (const column of columns) { assert.ok(table.columns.some(c => c.name === column), category + '.' + column); fields++; }
        }
        assert.equal(fields, 233);
        for (const table of current.filter(t => candidate.tables.includes(t.table))) {
          assert.equal(table.rls, true); assert.equal(table.anon_select, false);
          assert.equal(table.authenticated_select, candidate.exportTables.includes(table.table));
          assert.deepEqual(table.policies.map(p => p.command), candidate.exportTables.includes(table.table) ? ['r'] : []);
          assert.ok(table.columns.some(c => c.name === 'id' && c.type === 'uuid' && !c.nullable));
        }
      });
      await unchanged(db);
    });
    await t.test('full packaged transaction succeeds and repeat application refuses to overwrite', async () => {
      await db.exec(target.replaceAll('SET LOCAL', 'SET') + candidate.sql);
      await assert.rejects(db.transaction(tx => tx.exec(target + candidate.body)), /a17_baseline_drift|a17_existing_objects/);
      assert.equal((await db.query(catalog)).rows[0].inventory.tables.length, 43);
    });
  } finally { await db.close(); }
});

test('real SQL policies, constraints and actual export collector with synthetic accounts', async t => {
  const db = await openFixture();
  try {
    await db.transaction(tx => tx.exec(target + candidate.body));
    const seeded = await seedExportFixture(db);
    for (const actor of actors) await t.test('direct reads isolate synthetic actor ' + actors.indexOf(actor), async () => {
      for (const table of candidate.exportTables) {
        const expectedActor = actor === C && table === 'family_prayers' ? A : actor;
        const expected = seeded[expectedActor][table].map(r => r.id).sort();
        const result = await asActor(db, actor, tx => tx.query('SELECT id FROM public.' + table + ' ORDER BY id'));
        assert.deepEqual(result.rows.map(r => r.id), expected, table);
      }
      for (const table of candidate.exportTables) {
        const other = actor === B ? A : B;
        const guessed = seeded[other][table][0].id;
        assert.deepEqual((await asActor(db, actor, tx => tx.query('SELECT id FROM public.' + table + ' WHERE id=$1', [guessed]))).rows, [], table);
      }
    });
    for (const role of ['anon', 'service_role']) await t.test(role + ' has no direct access to the new tables or helper', async () => {
      for (const table of candidate.tables) await assert.rejects(asActor(db, A, tx => tx.query('SELECT * FROM public.' + table), {role}), {code: '42501'});
      await assert.rejects(asActor(db, A, tx => tx.query('SELECT private.staging_export_actor()'), {role}), {code: '42501'});
    });
    await t.test('authenticated users cannot read dependency tables or call the original private authority helper', async () => {
      for (const table of candidate.dependencyTables) await assert.rejects(asActor(db, A, tx => tx.query('SELECT * FROM public.' + table)), {code: '42501'});
      await assert.rejects(asActor(db, A, tx => tx.query('SELECT private.billing_require_active_actor()')), {code: '42501'});
    });
    for (const verb of ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) await t.test('ordinary-client ' + verb + ' is denied on every new table', async () => {
      for (const table of candidate.tables) {
        const sql = {INSERT: `INSERT INTO public.${table}(id) VALUES($1)`, UPDATE: `UPDATE public.${table} SET id=id`,
          DELETE: `DELETE FROM public.${table}`, TRUNCATE: `TRUNCATE public.${table} CASCADE`}[verb];
        await assert.rejects(asActor(db, A, tx => tx.query(sql, verb === 'INSERT' ? [id(999999)] : [])), {code: '42501'});
      }
    });
    for (const [name, actor, claims] of [
      ['missing session claim', A, {}], ['malformed session claim', A, {session_id: 'invalid'}],
      ['nonexistent session', A, {session_id: id(9999)}], ['another account session', A, {session_id: session(B)}],
      ['missing actor', null, {session_id: session(A)}],
    ]) await t.test(name + ' denies every new export table', async () => {
      for (const table of candidate.exportTables) await assert.rejects(asActor(db, actor, tx => tx.query('SELECT id FROM public.' + table), {claims}), {code: '42501'});
    });
    for (const [name, setup] of [
      ['expired session', `UPDATE auth.sessions SET not_after=statement_timestamp()-interval '1 second' WHERE user_id='${A}'`],
      ['session boundary', `UPDATE auth.sessions SET not_after=statement_timestamp() WHERE user_id='${A}'`],
      ['revoked session', `DELETE FROM auth.sessions WHERE user_id='${A}'`],
      ['banned account', `UPDATE auth.users SET banned_until=statement_timestamp()+interval '1 hour' WHERE id='${A}'`],
      ['deleted account', `UPDATE auth.users SET deleted_at=statement_timestamp() WHERE id='${A}'`],
    ]) await t.test(name + ' denies every new export table', async () => {
      for (const table of candidate.exportTables) await assert.rejects(db.transaction(async tx => {
        await tx.exec(setup); await tx.exec('SET LOCAL ROLE authenticated');
        await tx.query("SELECT set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)", [A, JSON.stringify({session_id: session(A)})]);
        await tx.query('SELECT id FROM public.' + table);
      }), {code: '42501'});
    });
    await t.test('active sessions without an explicit end date and elapsed bans remain valid', async () => {
      await rollback(db, async tx => {
        await tx.query('UPDATE auth.sessions SET not_after=NULL WHERE user_id=$1', [A]);
        await tx.query("UPDATE auth.users SET banned_until=statement_timestamp()-interval '1 second' WHERE id=$1", [A]);
        await tx.exec('SET LOCAL ROLE authenticated');
        await tx.query("SELECT set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)", [A, JSON.stringify({session_id: session(A)})]);
        assert.equal((await tx.query('SELECT count(*)::int n FROM public.memories')).rows[0].n, 1005);
      });
    });
    await t.test('metadata cannot impersonate another owner or grant privileged authority', async () => {
      const claims = {session_id: session(A), user_metadata: {role: 'admin', user_id: B}, app_metadata: {role: 'service_role', profile_id: B}};
      for (const table of candidate.exportTables.filter(t => t !== 'family_prayers')) {
        const rows = (await asActor(db, A, tx => tx.query('SELECT id FROM public.' + table + ' ORDER BY id'), {claims})).rows;
        assert.deepEqual(rows.map(r => r.id), seeded[A][table].map(r => r.id).sort());
      }
    });
    for (const [table, parent, column] of [['walk_reflections', 'walks', 'walk_id'], ['ask_messages', 'ask_conversations', 'conversation_id'], ['reach_conversations', 'reach_people', 'reach_person_id']]) {
      await t.test(table + ' cannot reference another owner even through an administrative write', async () => {
        await assert.rejects(db.query(`UPDATE public.${table} SET ${column}=$1 WHERE id=$2`, [recordId(parent, B), recordId(table, A)]), {code: '23503'});
        await assert.rejects(db.query(`UPDATE public.${parent} SET user_id=$1 WHERE id=$2`, [B, recordId(parent, A)]), {code: '23503'});
      });
    }
    await t.test('orphan profile ownership is rejected for all eight profile-owned tables', async () => {
      for (const table of candidate.exportTables.filter(t => ownership[t] === 'profile_id')) {
        await assert.rejects(db.query(`UPDATE public.${table} SET profile_id=$1 WHERE id=$2`, [id(9999), recordId(table, A)]), {code: '23503'});
      }
    });
    await t.test('optional REACH parent remains nullable and does not bypass ownership', async () => {
      await rollback(db, tx => tx.query('UPDATE public.reach_conversations SET reach_person_id=NULL WHERE id=$1', [recordId('reach_conversations', A)]));
    });
    for (const actor of actors) await t.test('actual export collector reads PostgreSQL for synthetic actor ' + actors.indexOf(actor), async () => {
      const state = sqlExportAdapter(db, actor), {exportUserData} = await loadExporter();
      const result = await exportUserData(actor), fields = exportFields();
      for (const table of TABLES) {
        const key = table === 'profiles' ? 'profile' : table;
        const input = seeded[actor][table] ?? [];
        assert.equal(result[key].length, input.length, table);
        assert.equal(result.export_manifest.table_counts[key], input.length);
        if (table !== 'profiles') assert.deepEqual(result[key].map(r => r.id).sort(), input.map(r => r.id).sort(), table);
        for (const row of result[key]) assert.deepEqual(Object.keys(row).sort(), [...fields[key]].sort(), table + ' fields');
        // Independent values are seed inputs, never copied from the export under test.
        for (const row of result[key]) {
          const original = table === 'profiles' ? input[0] : input.find(r => r.id === row.id);
          for (const [column, value] of Object.entries(original)) {
            if (fields[key].includes(column) && (value === null || typeof value !== 'object')) {
              if (column === 'guide_completed_at') assert.equal(Date.parse(row[column]), Date.parse(value));
              else assert.deepEqual(row[column], value, table + '.' + column);
            }
          }
        }
      }
      const text = JSON.stringify(result);
      assert.ok(!text.includes(CANARY));
      for (const label of ['A', 'B', 'C'].filter((_, i) => actors[i] !== actor)) assert.ok(!text.includes('SYNTHETIC_' + label));
      assert.equal(state.authReads, 2); assert.equal(state.unsubscriptions, 1);
      if (actor === A) { assert.equal(result.memories.length, 1005); assert.equal(state.queries.filter(q => q.table === 'memories').length, 28); }
      if (actor === C) for (const key of ['family_profiles', 'family_members', 'family_walks', 'family_prayers']) assert.deepEqual(result[key], []);
    });
    for (const options of [{failTable: 'legacy_year_reviews'}, {claims: {}}, {claims: {session_id: session(B)}}]) {
      await t.test('collector failure returns no partial export or provider diagnostic: ' + JSON.stringify(options), async () => {
        const state = sqlExportAdapter(db, A, options), {exportUserData} = await loadExporter();
        await assert.rejects(exportUserData(A), e => e.message === 'data_export_unavailable' && !String(e).includes(CANARY));
        assert.equal(state.unsubscriptions, 1);
      });
    }
    await t.test('all denied operations preserved fixture counts and release controls stay off', async () => {
      for (const table of candidate.tables) {
        const expected = actors.reduce((n, actor) => n + (seeded[actor][table]?.length ?? 0), 0);
        assert.equal((await db.query('SELECT count(*)::int n FROM public.' + table)).rows[0].n, expected, table);
      }
      assert.equal((await db.query('SELECT billing_candidate.release_enabled() enabled')).rows[0].enabled, false);
      for (const table of ['purchase_binding_config', 'grace_config', 'feature_enforcement_config']) {
        assert.deepEqual((await db.query('SELECT enabled FROM billing_candidate.' + table)).rows, [{enabled: false}]);
      }
    });
  } finally { await db.close(); }
});
