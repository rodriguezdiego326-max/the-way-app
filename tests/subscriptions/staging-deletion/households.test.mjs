// Offline SQL test. Auth rows here only model native FK cleanup. The real
// lifecycle needs ordinary sessions and the separately deployed handler.
import assert from 'node:assert/strict';
import {after, test} from 'node:test';
import {buildDeletionExtension} from '../../../scripts/assemble-deletion-extension.mjs';
import {openFixture} from '../isolated-ledger-fixture.mjs';
import {seedHouseholds, checkHouseholds, cleanupLedger} from './households.ts';

const db = await openFixture();
after(() => db.close());
await db.exec(buildDeletionExtension().sql);
const query = target => async (text, params = []) => (await target.query(text, params)).rows;
const sql = {
  unsafe: query(db),
  begin: run => db.transaction(tx => run({unsafe: query(tx)})),
};
const actors = Object.fromEntries(['owner', 'adult', 'keeper', 'leaver', 'sole'].map((key, index) =>
  [key, '74000000-0000-4000-8000-00000000000' + (index + 1)]));
await sql.unsafe('insert into auth.users(id) select unnest($1::uuid[])', [Object.values(actors)]);
await db.exec(`
  insert into public.profiles(id,display_name) select id,'Synthetic' from auth.users;
  insert into public.prayers(user_id,title) select id,'Synthetic prayer' from auth.users;
  insert into billing_candidate.daily_usage select id,current_date,'ask',1 from auth.users;
`);

test('a late seed failure rolls back household and ledger writes without exposing driver details', async () => {
  const fault = {
    ...sql,
    begin: run => sql.begin(async tx => {
      await run(tx);
      throw new Error('private fixture error ' + actors.owner);
    }),
  };
  await assert.rejects(seedHouseholds(fault, actors), {message: 'household_seed_failed'});
  await cleanupLedger(sql, actors);
  await cleanupLedger(sql, actors);
  const [empty] = await sql.unsafe(`select
    not exists(select from public.family_profiles)
    and not exists(select from public.family_walks)
    and not exists(select from billing_candidate.adult_review_requests)
    and not exists(select from billing_candidate.lineages) as ok`);
  assert.equal(empty.ok, true);
});

test('a pre-existing ledger stays untouched when the fixture refuses to seed', async () => {
  await sql.unsafe("insert into billing_candidate.lineages values('992610180001',$1)", [actors.keeper]);
  await assert.rejects(seedHouseholds(sql, actors), {message: 'household_seed_failed'});
  await cleanupLedger(sql, actors);
  assert.deepEqual(await sql.unsafe('select account_id from billing_candidate.lineages'), [{account_id: actors.keeper}]);
  await sql.unsafe("delete from billing_candidate.lineages where original_transaction_id='992610180001' and account_id=$1",
    [actors.keeper]);
});

test('Build 148 handles adult, owner and sole-owner deletion with pending seats and one expired lineage', async () => {
  await seedHouseholds(sql, actors);
  const [fixture] = await sql.unsafe(`select
    (select count(*)::int from billing_candidate.family_seats where state='pending') as pending,
    (select count(*)::int from billing_candidate.family_adult_eligibility) as eligible,
    (select count(*)::int from billing_candidate.observations where eligible) as entitled`);
  assert.deepEqual(fixture, {pending: 2, eligible: 0, entitled: 0});
  for (const [stage, families, members, seats] of [
    ['seed', 3, 5, 2], ['leaver', 3, 4, 1], ['owner', 3, 3, 0], ['sole', 2, 2, 0],
  ]) {
    if (stage !== 'seed') {
      await db.transaction(async tx => {
        await tx.exec('set local role service_role');
        await tx.query("select public.delete_account_data($1,'test')", [actors[stage]]);
      });
      await sql.unsafe('delete from auth.users where id=$1', [actors[stage]]);
    }
    const report = await checkHouseholds(sql, actors, stage);
    assert.deepEqual(report, {families, memberships: members, sharedWalks: families, sharedMembers: families,
      pendingSeats: seats, pendingReviews: members, survivorFingerprintsMatched: true,
      inactiveLedgerOwnershipPreserved: true});
  }
  assert.deepEqual(await sql.unsafe('select account_id from billing_candidate.lineages'), [{account_id: actors.owner}]);
  assert.deepEqual(await sql.unsafe('select profile_id,role from public.family_account_memberships order by profile_id'),
    [actors.adult, actors.keeper].map(profile_id => ({profile_id, role: 'OWNER'})));
  // Same cardinality and identities with corrupted survivor data must fail.
  await sql.unsafe("update public.prayers set title='Changed' where user_id=$1", [actors.keeper]);
  await assert.rejects(checkHouseholds(sql, actors, 'sole'), {message: 'household_check_failed'});
  await sql.unsafe("update public.prayers set title='Synthetic prayer' where user_id=$1", [actors.keeper]);
  await checkHouseholds(sql, actors, 'sole');
  await cleanupLedger(sql, actors);
  await cleanupLedger(sql, actors);
  const [clean] = await sql.unsafe(`select not exists(select from billing_candidate.observations)
    and not exists(select from billing_candidate.transaction_owners)
    and not exists(select from billing_candidate.lineages) as ok`);
  assert.equal(clean.ok, true);
});
