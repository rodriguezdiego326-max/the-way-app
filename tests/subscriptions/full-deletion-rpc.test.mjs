// Local PostgreSQL only. Exercise the complete Build 148 statement unchanged.
// The final auth.users DELETE models a separate FK boundary, not hosted Auth,
// session revocation, or provider deletion. All identities and ledger rows are synthetic.
import {after, test} from 'node:test';
import assert from 'node:assert/strict';
import {buildDeletionExtension} from '../../scripts/assemble-deletion-extension.mjs';
import {openFixture} from './isolated-ledger-fixture.mjs';

const db = await openFixture();
after(() => db.close());
await db.exec(buildDeletionExtension().sql);

const [owner, adult, unrelated] = [1, 2, 3].map(n => '72000000-0000-4000-8000-00000000000' + n);
const rows = async (sql, ...args) => (await db.query(sql, args)).rows;
const rpc = 'select public.delete_account_data($1::uuid, $2::text)';

function invoke(id, version, {role = 'service_role', fault = false} = {}) {
  return db.transaction(async tx => {
    // The trigger is created inside this transaction and disappears on rollback.
    // Fail at the actual final INSERT, after verifying the profile was removed.
    if (fault) await tx.exec(`
      create function pg_temp.reject_audit() returns trigger language plpgsql as $$
      begin
        if exists(select 1 from public.profiles where id = '${owner}') then
          raise exception 'profile still present';
        end if;
        raise exception 'synthetic_audit_failure';
      end; $$;
      create trigger reject_audit before insert on public.account_deletion_audit
        for each row execute function pg_temp.reject_audit();
    `);
    await tx.exec(`set local role ${role}`);
    await tx.query(rpc, [id, version]);
  });
}

test('clients cannot execute deletion or read or forge its audit, and the service must supply an ID', async () => {
  assert.deepEqual(await rows(`select rolname from pg_roles
    where rolname in ('service_role','authenticated','anon')
      and has_function_privilege(oid, 'public.delete_account_data(uuid,text)', 'execute')`),
  [{rolname: 'service_role'}]);
  for (const role of ['anon', 'authenticated']) {
    await assert.rejects(invoke(owner, 'client', {role}), {code: '42501'});
    for (const sql of ['select * from public.account_deletion_audit',
      'insert into public.account_deletion_audit default values']) {
      await assert.rejects(db.transaction(async tx => {
        await tx.exec(`set local role ${role}`);
        await tx.query(sql);
      }), {code: '42501'});
    }
  }
  await assert.rejects(invoke(null, 'invalid'), {code: 'P0001', message: 'user id is required'});
  assert.deepEqual(await rows('select * from public.account_deletion_audit'), []);
  assert.deepEqual(await rows(`select relrowsecurity from pg_class
    where oid = 'public.account_deletion_audit'::regclass`), [{relrowsecurity: true}]);
});

const personal = {
  profiles: 'id', legacy_letters: 'profile_id', ask_messages: 'user_id', ask_conversations: 'user_id',
  prayers: 'user_id', bible_notes: 'user_id', reach_people: 'user_id', shared_prayers: 'profile_id',
  rate_limit_buckets: 'identifier', beta_feedback: 'profile_id',
};
const ledger = ['billing_candidate.lineages', 'billing_candidate.transaction_owners', 'billing_candidate.observations'];
const tables = [...Object.keys(personal), ...ledger, 'auth.users', 'billing_candidate.daily_usage',
  'ai_usage_log', 'church_profiles', 'catechism_progress', 'family_profiles', 'family_members',
  'family_walks', 'family_account_memberships', 'family_invitations', 'billing_candidate.family_seats',
  'billing_candidate.adult_review_requests', 'account_deletion_audit'];

// Compare actual rows (including timestamps and content), not just table counts.
async function snapshot() {
  const [state] = await rows('select ' + tables.map(table => `
    (select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)), '[]') from ${table} t) as "${table}"`).join(','));
  return state;
}

async function seed() {
  await rows('insert into auth.users(id) select unnest($1::uuid[])', [owner, adult, unrelated]);
  await db.exec(`
    insert into public.profiles(id,display_name) select id,'Synthetic' from auth.users;
    insert into public.legacy_letters(profile_id,body) select id,'Letter' from auth.users;
    insert into public.ask_conversations(user_id,title) select id,'Conversation' from auth.users;
    insert into public.ask_messages(conversation_id,user_id,role,body)
      select id,user_id,'user','Question' from public.ask_conversations;
    insert into public.prayers(user_id,title) select id,'Prayer' from auth.users;
    insert into public.bible_notes(user_id,book,chapter,verse_start,verse_end) select id,'John',1,1,1 from auth.users;
    insert into public.reach_people(user_id,nickname) select id,'Person' from auth.users;
    insert into public.shared_prayers(profile_id,title) select id,'Shared' from auth.users;
    insert into public.rate_limit_buckets(identifier) select id::text from auth.users;
    insert into public.beta_feedback(profile_id,description) select id,'Comment' from auth.users;
    insert into public.ai_usage_log(user_id,provider,model) select id,'test','model' from auth.users;
    insert into public.ai_usage_log(session_id,provider,model) select id::text,'test','model' from auth.users;
    insert into public.church_profiles(user_id,name) select id,'Church ' || id from auth.users;
    insert into public.catechism_progress(user_id,question_number,question,answer) select id,1,'Q','A' from auth.users;
    insert into billing_candidate.daily_usage select id,current_date,'ask',1 from auth.users;
  `);
  const family = await db.transaction(async tx => {
    const actor = id => tx.query("select set_config('request.jwt.claim.sub',$1,true)", [id]);
    await tx.exec('set local role authenticated');
    await actor(unrelated);
    await tx.query("select public.create_family_profile('Other')");
    await actor(owner);
    const {rows: [{id}]} = await tx.query("select id from public.create_family_profile('Shared')");
    const {rows: [{invite_code}]} = await tx.query('select invite_code from public.create_family_invitation($1,24)', [id]);
    await actor(adult);
    const {rows: [{status}]} = await tx.query("select public.accept_family_invitation($1)->>'status' as status", [invite_code]);
    assert.equal(status, 'joined');
    return id;
  });
  await rows("insert into public.family_members(family_profile_id,nickname) values($1,'Child')", family);
  await rows("insert into public.family_walks(family_profile_id,topic,passage_reference) values($1,'Shared','John 1')", family);
  await rows(`insert into public.catechism_progress(user_id,family_profile_id,question_number,question,answer)
    values($1,$2,2,'Shared','A')`, owner, family);
  await rows(`insert into billing_candidate.adult_review_requests(membership_id,account_id)
    select id,profile_id from public.family_account_memberships`);
  await rows(`insert into billing_candidate.family_seats(
      family_id,purchaser_id,recipient_id,purchaser_membership_id,recipient_membership_id,state,accepted_at)
    select a.family_profile_id,a.profile_id,b.profile_id,a.id,b.id,'accepted',now()
    from public.family_account_memberships a join public.family_account_memberships b using(family_profile_id)
    where a.profile_id=$1 and b.profile_id=$2`, owner, adult);
  // Required environment literal in the candidate schema. No purchase or entitlement.
  assert.deepEqual(await rows(`select billing_candidate.record_observation('992001',$1,'992002',
    now(),now(),'com.rfgforge.solapath.family.monthly',5,now()-interval '1 day',false,'Production') as result`,
  owner), [{result: 'stored'}]);
  return family;
}

test('full RPC rolls back a final audit failure, transfers the household on retry and leaves Auth for last', async () => {
  const family = await seed();
  const before = await snapshot();
  assert.equal(before['billing_candidate.family_seats'].length, 1);
  for (const table of ledger) assert.equal(before[table].length, 1);
  // Deleting Auth first would violate an existing application foreign key.
  await assert.rejects(rows('delete from auth.users where id=$1', owner), {code: '23503'});
  assert.deepEqual(await snapshot(), before);

  await assert.rejects(invoke(owner, 'failed', {fault: true}), {code: 'P0001', message: 'synthetic_audit_failure'});
  assert.deepEqual(await snapshot(), before);

  const version = 'build-' + '1234567890'.repeat(3);
  await invoke(owner, '  ' + version + '  ');
  const deleted = await snapshot();
  for (const [table, key] of Object.entries(personal)) {
    assert.equal(before[table].length, 3, table);
    assert.deepEqual(deleted[table], before[table].filter(r => r[key] !== owner), table);
  }
  assert.deepEqual(deleted.ai_usage_log, before.ai_usage_log.filter(r => r.user_id !== owner && r.session_id !== owner));
  assert.deepEqual(deleted.church_profiles.filter(r => r.user_id !== null), before.church_profiles.filter(r => r.user_id !== owner));
  assert.deepEqual(await rows('select user_id,source from church_profiles where name=$1', 'Church ' + owner),
    [{user_id: null, source: 'released'}]);
  assert.deepEqual(deleted.catechism_progress, before.catechism_progress.filter(r => r.user_id !== owner || r.family_profile_id === family));
  assert.deepEqual(deleted.family_profiles.filter(r => r.id !== family), before.family_profiles.filter(r => r.id !== family));
  assert.equal(deleted.family_profiles.find(r => r.id === family)?.profile_id, adult);
  assert.deepEqual(deleted.family_account_memberships, before.family_account_memberships
    .filter(r => r.profile_id !== owner)
    .map(r => r.profile_id === adult ? {...r, role: 'OWNER', invited_by_profile_id: null} : r));
  assert.deepEqual(deleted.family_invitations, before.family_invitations.map(r => ({...r, created_by_profile_id: null})));
  assert.deepEqual(deleted['billing_candidate.family_seats'], []);
  const reviews = 'billing_candidate.adult_review_requests';
  assert.deepEqual(deleted[reviews], before[reviews].filter(r => r.account_id !== owner));
  for (const table of [...ledger, 'auth.users', 'billing_candidate.daily_usage', 'family_members', 'family_walks']) {
    assert.deepEqual(deleted[table], before[table], table);
  }
  const [audit] = deleted.account_deletion_audit;
  assert.equal(deleted.account_deletion_audit.length, 1);
  assert.deepEqual(Object.keys(audit).sort(), ['app_version', 'event', 'id', 'occurred_at']);
  assert.ok(Number.isFinite(Date.parse(audit.occurred_at)));
  assert.equal(audit.event, 'account_deletion');
  assert.equal(audit.app_version, version.slice(0, 32));

  // A committed data step may be retried while Auth still exists. Every
  // successful invocation writes its own audit, even for an absent profile.
  await invoke(owner, '   ');
  const retry = await snapshot();
  assert.deepEqual(await rows('select event,app_version from account_deletion_audit order by id'), [
    {event: 'account_deletion', app_version: version.slice(0, 32)},
    {event: 'account_deletion', app_version: 'unknown'},
  ]);
  assert.deepEqual(retry, {...deleted, account_deletion_audit: retry.account_deletion_audit});

  await rows('delete from auth.users where id=$1', owner);
  const final = await snapshot();
  assert.deepEqual(final, {
    ...retry,
    'auth.users': before['auth.users'].filter(r => r.id !== owner),
    'billing_candidate.daily_usage': before['billing_candidate.daily_usage'].filter(r => r.account_id !== owner),
    catechism_progress: retry.catechism_progress.map(r => r.family_profile_id === family ? {...r, user_id: null} : r),
  });
});
