// Execute the shipping Family/admin SQL under synthetic PostgreSQL roles.
// This is offline authorization evidence, never a Supabase or Apple session.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openFixture, sha256 } from '../isolated-ledger-fixture.mjs';
import { openBillingFixture } from '../staging-export/billing/sql-fixture.mjs';

const inventory = JSON.parse(readFileSync(new URL('./staging-definer-inventory.json', import.meta.url)));
const db = await openFixture();
after(() => db.close());
const ids = [1, 2, 3, 4].map(n => `81000000-0000-4000-8000-00000000000${n}`);
const [owner, adult, peer, invited] = ids;
const query = async (sql, args = []) => (await db.query(sql, args)).rows;
async function as(actor, sql, args = [], role = 'authenticated') {
  await query("select set_config('request.jwt.claim.sub',$1,false)", [actor]);
  assert.ok(['authenticated', 'anon'].includes(role));
  await db.exec('set role ' + role);
  try { return await query(sql, args); } finally { await db.exec('reset role'); }
}
let family, other;
test('nine callable Family/admin functions match the actual staging definitions and restricted grants', async () => {
  const expected = inventory.functions.filter(f => !f.proname.startsWith('export_'));
  assert.equal(expected.length, 9);
  for (const item of expected) {
    const [actual] = await query(`select pg_get_functiondef(p.oid) definition,p.proconfig,
      has_function_privilege('anon',p.oid,'EXECUTE') anon_execute,
      has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated_execute
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=$1`, [item.proname]);
    assert.equal(sha256(actual.definition), item.definition_sha256, item.proname + ' source drift');
    assert.deepEqual(actual.proconfig, item.proconfig);
    assert.equal(actual.anon_execute, false);
    assert.equal(actual.authenticated_execute, true);
  }
});
test('family creation binds to the authenticated actor; repeating it preserves that family', async () => {
  await query('insert into auth.users(id) select unnest($1::uuid[])', [ids]);
  await db.exec("insert into public.profiles(id,display_name) select id,'Generated test profile' from auth.users");
  [{ id: family }] = await as(owner, "select id from public.create_family_profile('Generated family')");
  [{ id: other }] = await as(peer, "select id from public.create_family_profile('Other family')");
  assert.notEqual(family, other);
  assert.deepEqual(await as(owner, "select id from public.create_family_profile('Another name')"), [{ id: family }]);
  assert.deepEqual(await query('select profile_id,role from public.family_account_memberships where family_profile_id=$1', [family]), [{ profile_id: owner, role: 'OWNER' }]);
});
test('outsiders cannot invite into, read members of, or revoke an invitation from another family', async () => {
  await assert.rejects(as(peer, 'select public.create_family_invitation($1,24)', [family]), /not_family_owner/);
  assert.deepEqual(await as(peer, 'select * from public.get_family_account_summaries($1)', [family]), []);
  const [invitation] = await as(owner, 'select id,invite_code from public.create_family_invitation($1,24)', [family]);
  assert.match(invitation.invite_code, /^[0-9a-f]{32}$/);
  await assert.rejects(as(peer, 'select public.revoke_family_invitation($1)', [invitation.id]), /not_family_owner/);
  assert.deepEqual(await query('select revoked_at from public.family_invitations where id=$1', [invitation.id]), [{ revoked_at: null }]);
  assert.deepEqual(await as(adult, "select public.accept_family_invitation($1)->>'status' status", [invitation.invite_code]), [{ status: 'joined' }]);
  await assert.rejects(as(invited, 'select public.accept_family_invitation($1)', [invitation.invite_code]), /already_used/);
});
test('ordinary adult membership cannot issue invitations, remove peers, or acquire a paid seat', async () => {
  await assert.rejects(as(adult, 'select public.create_family_invitation($1,24)', [family]), /not_family_owner/);
  await assert.rejects(as(adult, 'select public.remove_family_adult($1,$2)', [family, owner]), /not_family_owner/);
  const memberRows = await as(adult, 'select * from public.get_family_account_summaries($1)', [family]);
  assert.equal(memberRows.length, 2);
  assert.deepEqual(Object.keys(memberRows[0]).sort(), ['display_name', 'family_role', 'joined_at', 'profile_id']);
  assert.deepEqual(await query('select count(*)::int n from billing_candidate.family_seats'), [{ n: 0 }]);
  assert.deepEqual(await query('select count(*)::int n from billing_candidate.family_adult_eligibility'), [{ n: 0 }]);
});
test('revoked and expired invitations cannot add a new member', async () => {
  for (const reason of ['revoked', 'expired']) {
    const [invitation] = await as(owner, 'select id,invite_code from public.create_family_invitation($1,24)', [family]);
    if (reason === 'revoked') await as(owner, 'select public.revoke_family_invitation($1)', [invitation.id]);
    else await query("update public.family_invitations set expires_at=now()-interval '1 second' where id=$1", [invitation.id]);
    await assert.rejects(as(invited, 'select public.accept_family_invitation($1)', [invitation.invite_code]), new RegExp(reason));
    assert.deepEqual(await query('select count(*)::int n from public.family_account_memberships where profile_id=$1', [invited]), [{ n: 0 }]);
  }
});
test('leaving affects only the caller and does not remove another family or its owner', async () => {
  await assert.rejects(as(peer, 'select public.leave_family($1)', [family]), /not_a_member/);
  await assert.rejects(as(owner, 'select public.leave_family($1)', [family]), /owner_cannot_leave/);
  await as(adult, 'select public.leave_family($1)', [family]);
  assert.deepEqual(await query('select count(*)::int n from public.family_account_memberships where profile_id=$1', [adult]), [{ n: 0 }]);
  assert.deepEqual(await as(adult, 'select * from public.get_family_account_summaries($1)', [family]), []);
  assert.equal((await query('select count(*)::int n from public.family_account_memberships'))[0].n, 2);
});
test('admin role lookup exposes only the current active actor; its private table rejects direct client reads', async () => {
  await query("insert into private.app_admins(profile_id,role,active) values($1,'APP_OWNER',true)", [owner]);
  assert.deepEqual(await as(owner, 'select public.get_app_admin_role() role'), [{ role: 'APP_OWNER' }]);
  assert.deepEqual(await as(peer, 'select public.get_app_admin_role() role'), [{ role: null }]);
  await assert.rejects(as(peer, 'select * from private.app_admins'), /permission denied/);
  await query('update private.app_admins set active=false where profile_id=$1', [owner]);
  assert.deepEqual(await as(owner, 'select public.get_app_admin_role() role'), [{ role: null }]);
});
test('anonymous role cannot call any of the nine authenticated Family/admin entry points', async () => {
  for (const [sql, args] of [
    ['select public.create_family_profile($1)', ['Generated']],
    ['select public.create_family_invitation($1,24)', [family]],
    ['select public.accept_family_invitation($1)', ['invalid']],
    ['select public.preview_family_invitation($1)', ['invalid']],
    ['select public.revoke_family_invitation($1)', [family]],
    ['select public.remove_family_adult($1,$2)', [family, adult]],
    ['select public.leave_family($1)', [family]],
    ['select * from public.get_family_account_summaries($1)', [family]],
    ['select public.get_app_admin_role()', []],
  ]) await assert.rejects(as(peer, sql, args, 'anon'), /permission denied/);
});

test('both tested export RPCs match staging byte-for-byte with anonymous execution denied', async () => {
  const exports = await openBillingFixture();
  try {
    for (const item of inventory.functions.filter(f => f.proname.startsWith('export_'))) {
      const { rows: [actual] } = await exports.query(`select pg_get_functiondef(p.oid) definition,p.proconfig,
        has_function_privilege('anon',p.oid,'EXECUTE') anon_execute,
        has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated_execute
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=$1`, [item.proname]);
      assert.equal(sha256(actual.definition), item.definition_sha256, item.proname + ' source drift');
      assert.deepEqual(actual.proconfig, item.proconfig);
      assert.equal(actual.anon_execute, false);
      assert.equal(actual.authenticated_execute, true);
    }
  } finally { await exports.close(); }
});
