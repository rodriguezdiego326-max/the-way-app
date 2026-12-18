import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildDeletionExtension} from '../../scripts/assemble-deletion-extension.mjs';
import {openDecember9Fixture, read} from './isolated-ledger-fixture.mjs';

const candidate = () => buildDeletionExtension({withTranslation:true});
const {sql,tables,sha256} = candidate();
const exercise = read('staging-deletion-rollback.sql');

test('exact staging package covers all missing relations, both parents and attribution without replaying history', () => {
  const report = JSON.parse(read('evidence/DELETION-AND-RECOVERY-2026-12-10.json'));
  const missing = report.staging.deletionPrerequisites.missing_relations;
  assert.equal(missing.length,56);
  assert.deepEqual(tables,[...missing,'circles','church_groups','church_live_translation_settings'].sort());
  assert.equal(sha256,'cc07501a4f241100ad4b5a1afe8634faf4177f496ff63b2c63a29b87f02db12e');
  assert.equal(candidate().sql,sql);
  assert.doesNotMatch(sql,/cron\.schedule|net\.http|auth_uid|create trigger|create policy|create extension|https?:|update \w+ set user_id = auth_uid/i);
  assert.equal((sql.match(/ADD COLUMN user_id uuid;/gi) ?? []).length,22);
  assert.equal((sql.match(/CREATE OR REPLACE FUNCTION/gi) ?? []).length,1);
});

test('manifest, historical source and corrective DDL drift each block assembly', () => {
  for (const segment of ['deletion-extension-source.json','build148_shared_family_accounts','attribution.sql']) {
    assert.throws(()=>buildDeletionExtension({
      withTranslation:true, read:path => read('../../'+path) + (path.includes(segment)?'\n':''),
    }),/drift/);
  }
});

test('occupied, untrusted or enabled destinations fail before creation and rollback exercise leaves no rows', async () => {
  const db = await openDecember9Fixture();
  try {
    for (const setup of [
      "insert into auth.users(id) values(gen_random_uuid())",
      'grant create on schema public to anon',
      'update billing_candidate.grace_config set enabled=true',
      'create table public.prayers(existing integer)',
    ]) {
      await assert.rejects(db.transaction(async tx=>{
        await tx.exec(setup);
        await tx.exec(sql);
      }),/deletion extension needs|refusing to overwrite/);
    }
    await db.exec(sql);
    await assert.rejects(db.exec(sql), /refusing to overwrite/);
    const result = (await db.exec(exercise)).at(-1).rows;
    assert.deepEqual(result,[{scope:'database-only deletion rehearsal',auth_rows:0,profiles:0,
      audits:0,translation_settings:0,households:0,seats:0}]);
    const nonempty = tables.map(name=>'select 1 from public.'+name).join(' union all ');
    assert.deepEqual((await db.query(nonempty)).rows,[]);
  } finally { await db.close(); }
});
