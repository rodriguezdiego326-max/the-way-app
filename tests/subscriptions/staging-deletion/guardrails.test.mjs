// Offline SQL only. Read the launcher's bound query as syntax. Never load its
// HTTP server, JWT verifier, or database driver. Auth tables are local shims.
import assert from 'node:assert/strict';
import {after, test} from 'node:test';
import ts from 'typescript';
import {buildDeletionExtension} from '../../../scripts/assemble-deletion-extension.mjs';
import {openDecember9Fixture, read} from '../isolated-ledger-fixture.mjs';

const prepare = read('staging-deletion/prepare.sql');
const retire = read('staging-deletion/retire.sql');
const source = ts.createSourceFile('launcher.ts', read('staging-deletion/launcher.ts'), ts.ScriptTarget.ES2022);
const statements = [];
function collect(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(source) === 'bound') {
    assert.ok(ts.isAwaitExpression(node.initializer));
    const call = node.initializer.expression;
    assert.ok(ts.isCallExpression(call));
    assert.equal(call.expression.getText(source), 'sql.unsafe');
    assert.ok(ts.isNoSubstitutionTemplateLiteral(call.arguments[0]));
    assert.equal(call.arguments[1].getText(source), '[sha]');
    statements.push(call.arguments[0].text);
  }
  ts.forEachChild(node, collect);
}
collect(source);
assert.equal(statements.length, 1);
const [bound] = statements;
const revision = 'a'.repeat(40);
const actor = '76000000-0000-4000-8000-000000000001';
const extension = buildDeletionExtension({withTranslation: true});
const db = await openDecember9Fixture();
after(() => db.close());
await db.exec(extension.sql);
await db.exec(`create schema supabase_migrations;
  create table supabase_migrations.schema_migrations(version text primary key, statements text[]);`);
const rows = async (sql, ...args) => (await db.query(sql, args)).rows;
// Multiple text elements exercise the launcher's exact newline join and SHA-256.
await rows("insert into supabase_migrations.schema_migrations values ('20261210161822',$1::text[])",
  extension.sql.split('\n'));
const claim = async (sha = revision) => (await rows(bound, sha)).length;
const arm = () => rows(`insert into private.deletion_rehearsal(revision,expires_at)
  values ($1,clock_timestamp()+interval '5 minutes')`, revision);

function isolated(name, run) {
  test(name, async () => {
    await db.exec('begin');
    try {
      await run();
    } finally {
      await db.exec('rollback');
    }
  });
}

async function rejected(action, expected) {
  await db.exec('savepoint expected_error');
  await assert.rejects(action(), expected);
  await db.exec('rollback to savepoint expected_error; release savepoint expected_error');
}

isolated('preparation rejects existing data, enabled billing, jobs and custom triggers', async () => {
  for (const change of [
    'insert into auth.users(id) values(gen_random_uuid())',
    'insert into public.account_deletion_audit default values',
    'update billing_candidate.grace_config set enabled=true',
    'update billing_candidate.feature_enforcement_config set enabled=true',
    'update billing_candidate.purchase_binding_config set enabled=true',
    'create schema cron; create table cron.job(id int)',
    `create function pg_temp.probe() returns trigger language plpgsql as $$begin return new; end$$;
      create trigger probe before insert on auth.users for each row execute function pg_temp.probe()`,
  ]) {
    await rejected(() => db.exec(change + ';\n' + prepare), /not empty disabled staging/);
    assert.deepEqual(await rows("select to_regclass('private.deletion_rehearsal') as control"), [{control: null}]);
  }
});

isolated('anonymous, user and service roles cannot inspect, arm, claim or alter rehearsal controls', async () => {
  await db.exec(prepare);
  await arm();
  assert.deepEqual(await rows(`select relrowsecurity from pg_class
    where oid='private.deletion_rehearsal'::regclass`), [{relrowsecurity: true}]);
  for (const role of ['anon', 'authenticated', 'service_role']) {
    assert.deepEqual(await rows(`select has_table_privilege($1,'private.deletion_rehearsal',
      'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as allowed`, role), [{allowed: false}]);
    await db.exec('set local role ' + role);
    for (const action of [
      () => rows('select * from private.deletion_rehearsal'), arm, () => claim(),
      () => rows('update private.deletion_rehearsal set claimed_at=null'),
      () => rows('delete from private.deletion_rehearsal'),
    ]) await rejected(action, {code: '42501'});
    await db.exec('reset role');
  }
  assert.equal(await claim(), 1);
});

isolated('only the armed revision and exact recorded migration can claim once, with no replay', async () => {
  await db.exec(prepare);
  assert.equal(await claim(), 0);
  await arm();
  assert.equal(await claim('b'.repeat(40)), 0);
  await db.exec("update supabase_migrations.schema_migrations set version='wrong'");
  assert.equal(await claim(), 0);
  await db.exec(`update supabase_migrations.schema_migrations
    set version='20261210161822',statements[1]='wrong'`);
  assert.equal(await claim(), 0);
  await rows('update supabase_migrations.schema_migrations set statements=$1::text[]', extension.sql.split('\n'));
  assert.equal(await claim(), 1);
  assert.equal(await claim(), 0);
  assert.deepEqual(await rows('select claimed_at is not null as used from private.deletion_rehearsal'), [{used: true}]);
});

isolated('invalid revisions, excessive lifetimes and expired arms cannot start the rehearsal', async () => {
  await db.exec(prepare);
  await rejected(() => rows("insert into private.deletion_rehearsal(revision,expires_at) values('bad',now())"),
    {code: '23514'});
  await rejected(() => rows(`insert into private.deletion_rehearsal(revision,expires_at)
    values($1,clock_timestamp()+interval '21 minutes')`, revision), {code: '23514'});
  await rows(`insert into private.deletion_rehearsal(revision,prepared_at,expires_at)
    values($1,now()-interval '2 minutes',now()-interval '1 minute')`, revision);
  assert.equal(await claim(), 0);
});

async function seed() {
  await rows('insert into auth.users(id) values($1)', actor);
  await rows('insert into auth.sessions(id,user_id) values(gen_random_uuid(),$1)', actor);
  await rows("insert into public.profiles(id,display_name) values($1,'Synthetic')", actor);
  await rows("insert into public.prayers(user_id,title) values($1,'Synthetic prayer')", actor);
  await rows("insert into billing_candidate.daily_usage values($1,current_date,'ask',1)", actor);
}

isolated('a pinned failure prevents claiming and the two failure modes are mutually exclusive', async () => {
  await db.exec(prepare);
  await arm();
  await seed();
  await rejected(() => rows('update private.deletion_rehearsal set block_data=$1,block_auth=$1', actor),
    {code: '23514'});
  for (const column of ['block_data', 'block_auth']) {
    await rows(`update private.deletion_rehearsal set ${column}=$1`, actor);
    assert.equal(await claim(), 0);
    await rows(`update private.deletion_rehearsal set ${column}=null`);
  }
  assert.equal(await claim(), 1);
});

const dataDelete = () => db.exec(`set local role service_role;
  select public.delete_account_data('${actor}'::uuid,'guardrails-test'); reset role;`);
// Model the Auth phase separately. The local session FK has no automatic cascade.
const authDelete = () => db.exec(`delete from auth.sessions where user_id='${actor}';
  delete from auth.users where id='${actor}';`);
const snapshot = () => rows('select ' + ['auth.users', 'auth.sessions', 'public.profiles', 'public.prayers',
  'billing_candidate.daily_usage', 'public.account_deletion_audit'].map(table =>
  `(select jsonb_agg(to_jsonb(r) order by to_jsonb(r)) from ${table} r) as "${table}"`).join(','));

for (const phase of ['data', 'auth']) {
  isolated(`the ${phase} blocker preserves the expected state, then release permits retry and retirement`, async () => {
    await db.exec(prepare);
    await arm();
    assert.equal(await claim(), 1);
    await seed();
    await rows(`update private.deletion_rehearsal set block_${phase}=$1 where revision=$2`, actor, revision);
    if (phase === 'auth') await dataDelete();
    const before = await snapshot();
    await rejected(phase === 'data' ? dataDelete : authDelete,
      {code: '23001', constraint: `deletion_rehearsal_block_${phase}_fkey`});
    assert.deepEqual(await snapshot(), before);
    const [state] = before;
    for (const key of ['auth.users', 'auth.sessions', 'billing_candidate.daily_usage']) assert.equal(state[key].length, 1);
    for (const key of ['public.profiles', 'public.prayers']) assert.equal(state[key]?.length ?? 0, phase === 'auth' ? 0 : 1);
    assert.equal(state['public.account_deletion_audit']?.length ?? 0, phase === 'auth' ? 1 : 0);
    await rejected(() => db.exec(retire), /unresolved staging fixtures/);
    await rows('update private.deletion_rehearsal set block_data=null,block_auth=null where revision=$1', revision);
    await rejected(() => db.exec(retire), /unresolved staging fixtures/);
    await dataDelete();
    await authDelete();
    const [final] = await snapshot();
    const audit = final['public.account_deletion_audit'];
    assert.equal(audit.length, phase === 'auth' ? 2 : 1);
    assert.ok(audit.every(row => row.app_version === 'guardrails-test' && row.event === 'account_deletion'));
    await rows("delete from public.account_deletion_audit where app_version='guardrails-test'");
    assert.ok(Object.values((await snapshot())[0]).every(value => value === null));
    await db.exec(retire);
    assert.deepEqual(await rows("select to_regclass('private.deletion_rehearsal') as control"), [{control: null}]);
  });
}
