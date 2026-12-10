// Local SQL only. PGlite supplies PostgreSQL, with minimal Auth foreign keys and
// identity shims. This exercises only Build 148's Family block and profile delete,
// never the complete data RPC, hosted Auth deletion, or an Apple purchase.
import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {sqlStatements} from '../../scripts/assemble-subscription-staging-bootstrap.mjs';
import {manifest, openFixture, read, sha256} from './isolated-ledger-fixture.mjs';

const source = manifest.sources.find(s => s.id === 'family_membership');
assert.equal(source.path, 'supabase/migrations/20261115193033_build148_shared_family_accounts.sql');
const migration = read('../../' + source.path);
assert.equal(sha256(migration), source.sha256);
const definitions = sqlStatements(migration).filter(s => s.text.startsWith('CREATE OR REPLACE FUNCTION public.delete_account_data('));
assert.equal(definitions.length, 1);
const body = definitions[0].text;
const family = body.match(/^SELECT \* INTO v_membership FROM public\.family_account_memberships WHERE profile_id = p_user_id;[\s\S]*?^DELETE FROM public\.family_account_memberships WHERE profile_id = p_user_id;$/gm);
const profile = body.match(/^DELETE FROM public\.profiles WHERE id = p_user_id;$/gm);
assert.equal(family?.length, 1);
assert.equal(profile?.length, 1);
assert.ok(body.indexOf(family[0]) < body.indexOf(profile[0]));

const db = await openFixture();
after(() => db.close());
await db.exec(`
  create function pg_temp.family_fragment(p_user_id uuid, inject_fault boolean) returns void language plpgsql as $$
  declare v_membership public.family_account_memberships%rowtype; v_successor uuid;
  begin
    ${family[0]}
    ${profile[0]}
    if inject_fault then raise exception 'synthetic_late_failure'; end if;
  end; $$;
`);

const [owner, adult, second, outsider] = [1,2,3,4].map(n => '71000000-0000-4000-8000-00000000000' + n);
const rows = async (query, ...args) => (await db.query(query, args)).rows;
const actor = id => rows("select set_config('request.jwt.claim.sub',$1,true)", id);
const remove = (id, fault = false) => rows('select pg_temp.family_fragment($1,$2)', id, fault);
const tables = ['profiles','family_profiles','family_account_memberships','family_members','family_walks','family_invitations',
  'billing_candidate.family_seats','billing_candidate.adult_review_requests','billing_candidate.lineages','billing_candidate.daily_usage'];
const snapshot = () => rows('select ' + tables.map((t,i) =>
  `(select jsonb_agg(to_jsonb(r) order by to_jsonb(r)) from ${t} r) as t${i}`).join(','));

async function seed(adults) {
  await rows('insert into auth.users(id) select unnest($1::uuid[])', [owner,...adults,outsider]);
  await db.exec(`
    insert into public.profiles(id,display_name) select id,'Synthetic' from auth.users;
    insert into billing_candidate.daily_usage select id,current_date,'ask',1 from auth.users;
    set local role authenticated;`);
  await actor(outsider);
  await rows("select public.create_family_profile('Other')");
  await actor(owner);
  const [{id}] = await rows("select id from public.create_family_profile('Synthetic')");
  await rows("insert into public.family_members(family_profile_id,nickname) values($1,'Synthetic child')",id);
  await rows("insert into public.family_walks(family_profile_id,topic,passage_reference) values($1,'Shared walk','John 1')",id);
  for (const member of adults) {
    await actor(owner);
    const [{invite_code}] = await rows('select invite_code from public.create_family_invitation($1,24)',id);
    await actor(member);
    assert.deepEqual(await rows("select public.accept_family_invitation($1)->>'status' as status",invite_code), [{status:'joined'}]);
  }
  await db.exec('reset role');
  // Synthetic storage fixtures only. No entitlement or eligibility is granted.
  await rows("insert into billing_candidate.lineages values('991999',$1)", owner);
  await rows('insert into billing_candidate.adult_review_requests(membership_id,account_id) select id,profile_id from public.family_account_memberships where family_profile_id=$1',id);
  if (adults.length) {
    await rows(`insert into billing_candidate.family_seats(family_id,purchaser_id,recipient_id,purchaser_membership_id,recipient_membership_id,state,accepted_at)
      select a.family_profile_id,a.profile_id,b.profile_id,a.id,b.id,'accepted',now()
      from public.family_account_memberships a join public.family_account_memberships b using(family_profile_id)
      where a.profile_id=$1 and b.profile_id=$2`,owner,adults[0]);
    assert.equal((await rows('select * from billing_candidate.family_seats')).length,1);
  }
  return id;
}

function scenario(name, adults, target, successor, {fault = false, earliest = null} = {}) {
  test(name, async () => {
    await db.exec('begin');
    try {
      const familyId = await seed(adults);
      if (earliest) {
        await rows("update public.family_account_memberships set joined_at=now()-interval '1 day' where profile_id=$1",earliest);
      }
      if (fault) {
        const before = await snapshot();
        await db.exec('savepoint before_fault');
        await assert.rejects(remove(target,true), /synthetic_late_failure/);
        await db.exec('rollback to savepoint before_fault');
        assert.deepEqual(await snapshot(), before);
      }
      await remove(target);
      const survivors = [owner,...adults].filter(p => p !== target).sort();
      assert.deepEqual(await rows('select profile_id from public.family_profiles where id=$1',familyId), successor ? [{profile_id:successor}] : []);
      assert.deepEqual(await rows('select profile_id,role from public.family_account_memberships where family_profile_id=$1 order by profile_id',familyId),
        survivors.map(profile_id => ({profile_id,role:profile_id === successor ? 'OWNER' : 'ADULT'})));
      assert.deepEqual(await rows('select id from public.profiles order by id'),[...survivors,outsider].map(id => ({id})));
      assert.deepEqual(await rows("select profile_id from public.family_profiles where family_name='Other'"),[{profile_id:outsider}]);
      assert.deepEqual(await rows('select nickname from public.family_members where family_profile_id=$1',familyId), successor ? [{nickname:'Synthetic child'}] : []);
      assert.deepEqual(await rows('select topic from public.family_walks where family_profile_id=$1',familyId), successor ? [{topic:'Shared walk'}] : []);
      assert.deepEqual(await rows('select account_id from billing_candidate.adult_review_requests order by account_id'),survivors.map(account_id => ({account_id})));
      assert.deepEqual(await rows('select * from billing_candidate.family_seats'),[]);
      assert.deepEqual(await rows('select account_id from billing_candidate.lineages'),[{account_id:owner}]);
      // Usage is attached to auth.users and survives the separate profile step.
      assert.deepEqual(await rows('select used from billing_candidate.daily_usage where account_id=$1',target),[{used:1}]);
      await rows('delete from auth.users where id=$1',target);
      assert.deepEqual(await rows('select account_id from billing_candidate.daily_usage order by account_id'),[...survivors,outsider].map(account_id => ({account_id})));
      assert.deepEqual(await rows('select account_id from billing_candidate.lineages'),[{account_id:owner}]);
      assert.deepEqual(await rows(`select enabled from billing_candidate.purchase_binding_config
        union all select enabled from billing_candidate.grace_config
        union all select enabled from billing_candidate.feature_enforcement_config`),Array(3).fill({enabled:false}));
    } finally {
      await db.exec('rollback');
    }
  });
}

scenario('Family fragment removes an adult and preserves the owner and shared data', [adult], adult, owner);
scenario('Family fragment transfers ownership without transferring the seat or lineage', [adult], owner, adult);
scenario('Family fragment removes a sole-owner household and its shared data', [], owner, null);
scenario('Family fragment prioritizes the earliest adult over a lower profile ID', [adult,second], owner, second, {earliest: second});
// Both joined_at timestamps use transaction time, so the lower profile ID wins the tie.
scenario('Family fragment rolls back a late fault and retries tied successor selection', [second,adult], owner, adult, {fault: true});
