// In-memory reproduction of the Build 148 RPC with the later translation FKs.
// Keep the unmodified foundation separate from the proposed attribution change.
// No provider configuration, external service, or hosted Auth request is involved.
import {after, test} from 'node:test';
import assert from 'node:assert/strict';
import {sqlStatements} from '../../scripts/assemble-subscription-staging-bootstrap.mjs';
import {buildDeletionExtension} from '../../scripts/assemble-deletion-extension.mjs';
import {openFixture, read, sha256} from './isolated-ledger-fixture.mjs';

const foundation = read('../../supabase/migrations/20261118224500_church_live_translation_foundation.sql');
assert.equal(sha256(foundation), '301a23e6b54d8dc43ada437e7b59df8395f59b2ff030a4a6307456c2ca46330d');
const [settings, rls] = sqlStatements(foundation);
assert.match(settings.text, /^create table if not exists public\.church_live_translation_settings \(/);
assert.equal(rls.text, 'alter table public.church_live_translation_settings enable row level security;');
const candidate = read('./deletion-translation-attribution.sql');
assert.equal(sha256(candidate), 'a69a434ed70209aa5112345d8b15de0b65849b663d07a51d7cbf5a33e1d2a441');

const db = await openFixture();
after(() => db.close());
await db.exec(buildDeletionExtension().sql);
await db.exec(settings.text + '\n' + rls.text);

const [target, other, church] = [1, 2, 3].map(n => '73000000-0000-4000-8000-00000000000' + n);
const rows = async (sql, ...args) => (await db.query(sql, args)).rows;
const tables = ['auth.users', 'public.profiles', 'public.prayers', 'public.church_profiles',
  'public.church_memberships', 'public.church_live_translation_settings', 'public.account_deletion_audit'];
const snapshot = () => rows('select ' + tables.map(table =>
  `(select jsonb_agg(to_jsonb(r) order by to_jsonb(r)) from ${table} r) as "${table}"`).join(','));

async function seed(creator, updater) {
  await rows('insert into auth.users(id) values ($1), ($2)', target, other);
  await rows("insert into public.profiles(id,display_name) select id,'Synthetic' from auth.users");
  await rows("insert into public.prayers(user_id,title) values ($1,'Private prayer')", target);
  await rows("insert into public.church_profiles(id,user_id,name) values ($1,$2,'Synthetic church')", church, target);
  await rows(`insert into public.church_memberships(church_id,profile_id,verified_church_role)
    select $1,id,'CHURCH_ADMIN' from public.profiles`, church);
  await rows(`insert into public.church_live_translation_settings
    (church_id,created_by_profile_id,updated_by_profile_id) values ($1,$2,$3)`, church, creator, updater);
}

function scenario(name, creator, updater, {patch = false, blockedBy} = {}) {
  test('Live translation settings | ' + name, async () => {
    await db.exec('begin');
    try {
      await seed(creator, updater);
      const before = await snapshot();
      if (patch) {
        await db.exec(candidate);
        assert.deepEqual(await snapshot(), before);
      }
      await db.exec('savepoint deletion; set local role service_role');
      const call = rows("select public.delete_account_data($1::uuid, 'local-test')", target);
      if (blockedBy) {
        await assert.rejects(call, {
          code: '23001', constraint: `church_live_translation_settings_${blockedBy}_fkey`,
        });
        await db.exec('rollback to savepoint deletion');
        assert.deepEqual(await snapshot(), before);
        assert.deepEqual(await rows('select * from public.account_deletion_audit'), []);
      } else {
        await call;
        await db.exec('reset role');
        assert.deepEqual(await rows('select id from public.profiles'), [{id: other}]);
        assert.deepEqual(await rows('select * from public.prayers'), []);
        assert.deepEqual(await rows('select profile_id from public.church_memberships'), [{profile_id: other}]);
        assert.deepEqual(await rows('select id,user_id,source from public.church_profiles'),
          [{id: church, user_id: null, source: 'released'}]);
        const key = 'public.church_live_translation_settings';
        assert.deepEqual((await snapshot())[0][key], [{
          ...before[0][key][0],
          created_by_profile_id: creator === target ? null : creator,
          updated_by_profile_id: updater === target ? null : updater,
        }]);
        assert.deepEqual(await rows('select event from public.account_deletion_audit'), [{event: 'account_deletion'}]);
      }
    } finally {
      await db.exec('rollback');
    }
  });
}

// Isolate each RESTRICT key. When both reference one profile, the first FK
// failure could hide the second. The control has no reference to the target.
scenario('original creator FK blocks deletion and all data changes roll back', target, other,
  {blockedBy: 'created_by_profile_id'});
scenario('original updater FK blocks deletion and all data changes roll back', other, target,
  {blockedBy: 'updated_by_profile_id'});
scenario('original FKs allow deletion for an unrelated profile', other, other);
scenario('candidate clears only the creator', target, other, {patch: true});
scenario('candidate clears only the updater', other, target, {patch: true});
scenario('candidate clears both references to the deleted profile', target, target, {patch: true});
scenario('candidate keeps both references to another profile', other, other, {patch: true});

test('Attribution candidate retains the profile FKs, church cascade and RLS switch', async () => {
  await db.exec('begin');
  try {
    await seed(target, other);
    await db.exec(candidate);
    assert.deepEqual(await rows(`select relrowsecurity from pg_class
      where oid = 'public.church_live_translation_settings'::regclass`), [{relrowsecurity: true}]);
    for (const column of ['created_by_profile_id', 'updated_by_profile_id']) {
      await db.exec('savepoint invalid_reference');
      await assert.rejects(rows(`update public.church_live_translation_settings set ${column} = $1`, church),
        {code: '23503', constraint: `church_live_translation_settings_${column}_fkey`});
      await db.exec('rollback to savepoint invalid_reference; release savepoint invalid_reference');
    }
    await rows('delete from public.church_profiles where id = $1', church);
    assert.deepEqual(await rows('select * from public.church_live_translation_settings'), []);
  } finally {
    await db.exec('rollback');
  }
});
