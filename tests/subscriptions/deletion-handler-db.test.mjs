// Historical A-19 / A-20 legacy integration. The preserved historical handler and PostgreSQL data RPC
// run unchanged. The session-aware customer route has its separate paired-runtime test. Tokens, the Auth API and its session cleanup are test doubles.
// No JWT verification, hosted session revocation or device relaunch is claimed.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Script} from 'node:vm';
import {createHash} from 'node:crypto';
import ts from 'typescript';
import {buildDeletionExtension} from '../../scripts/assemble-deletion-extension.mjs';
import {openFixture, read} from './isolated-ledger-fixture.mjs';

const source = read('./release-host/customer-closure/legacy-delete-account.ts');
assert.equal(createHash('sha1').update('blob '+Buffer.byteLength(source)+'\0').update(source).digest('hex'),'d548489edb0ef4eff2bc39876fb30f58ab6f6d2c');
const {outputText} = ts.transpileModule(source, {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
});
const code = new Script(outputText, {filename: 'legacy-delete-account.ts'});
const extension = buildDeletionExtension({withTranslation: true});
const [caller, other, first, second, third] = [1,2,3,4,5].map(n => '74000000-0000-4000-8000-00000000000' + n);
const sessions = new Map([
  ['phone', [caller, first]], ['tablet', [caller, second]],
  ['unrelated', [other, third]], ['mismatched', [caller, third]],
]);

async function setup(t) {
  const db = await openFixture();
  t.after(() => db.close());
  await db.exec(extension.sql);
  await db.query('insert into auth.users(id) values($1),($2)', [caller, other]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$2),($3,$2),($4,$5)',
    [first, caller, second, third, other]);
  await db.exec(`
    insert into public.profiles(id,display_name) select id,'Synthetic profile' from auth.users;
    insert into public.prayers(user_id,title) select id,'Synthetic prayer' from auth.users;
    insert into billing_candidate.daily_usage select id,current_date,'ask',1 from auth.users;
  `);
  await db.query("insert into public.church_profiles(user_id,name) values($1,'Shared')", [other]);
  await db.query(`insert into public.church_live_translation_settings(church_id,created_by_profile_id,updated_by_profile_id)
    select id,$1,$2 from public.church_profiles`, [caller, other]);
  return db;
}

async function identify(db, token) {
  if (!sessions.has(token)) return null;
  const pair = sessions.get(token);
  return db.transaction(async tx => {
    await tx.exec('set local role service_role');
    const {rows: [{active}]} = await tx.query('select public.billing_check_active_session($1,$2) as active', pair);
    return active ? {id: pair[0]} : null;
  });
}

// A fresh runtime for every request prevents the retry from relying on any
// previous request's identity, response or in-memory profile.
async function request(db, token, fault) {
  const calls = [], logs = [];
  const client = {
    auth: {
      async getUser(value) {
        calls.push('verify');
        return {data: {user: await identify(db, value)}, error: null};
      },
      admin: {
        async deleteUser(id) {
          calls.push('auth');
          assert.equal(id, caller);
          try {
            // The isolated auth.sessions shim has no automatic cascade.
            // Model both operations in a second transaction, independent of the RPC.
            await db.transaction(async tx => {
              await tx.query('delete from auth.sessions where user_id=$1', [id]);
              const {rows} = await tx.query('delete from auth.users where id=$1 returning id', [id]);
              assert.deepEqual(rows, [{id}]);
              if (fault === 'auth') await tx.exec("do $$ begin raise exception 'synthetic_auth_fault'; end $$");
            });
          } catch (error) {
            if (error.message !== 'synthetic_auth_fault') throw error;
            return {error: {status: 503}};
          }
          return {error: null};
        },
      },
    },
    async rpc(name, args) {
      calls.push('data');
      assert.equal(name, 'delete_account_data');
      assert.equal(args.p_user_id, caller);
      try {
        await db.transaction(async tx => {
          if (fault === 'data') await tx.exec(`
            create function pg_temp.reject_audit() returns trigger language plpgsql as $$
            begin raise exception 'synthetic_data_fault'; end; $$;
            create trigger reject_audit after insert on public.account_deletion_audit
              for each row execute function pg_temp.reject_audit();
          `);
          await tx.exec('set local role service_role');
          await tx.query('select public.delete_account_data($1,$2)', [args.p_user_id, args.p_app_version]);
        });
      } catch (error) {
        if (error.message !== 'synthetic_data_fault') throw error;
        return {error: {code: error.code}};
      }
      if (fault === 'lost-response') throw new Error('synthetic RPC response loss after commit');
      return {error: null};
    },
  };
  let handler;
  const env = {SUPABASE_URL: 'https://offline.invalid', SUPABASE_SERVICE_ROLE_KEY: 'synthetic'};
  code.runInNewContext({
    exports: {}, Error, Response,
    console: {error: (...args) => logs.push(args)},
    Deno: {env: {get: key => env[key]}, serve: fn => {handler = fn;}},
    require(id) {
      if (id === 'jsr:@supabase/functions-js/edge-runtime.d.ts') return {};
      assert.equal(id, 'npm:@supabase/supabase-js@2');
      return {createClient: () => client};
    },
  }, {contextCodeGeneration: {strings: false, wasm: false}});
  const response = await handler(new Request(env.SUPABASE_URL + '/delete-account', {
    method: 'POST', headers: {Authorization: 'Bearer ' + token},
    body: JSON.stringify({userId: other, p_user_id: other, appVersion: '0.3.0 (363)'}),
  }));
  return [response.status, await response.json(), calls, logs];
}

async function snapshot(db) {
  const tables = ['auth.users', 'auth.sessions', 'billing_candidate.daily_usage', 'profiles', 'prayers',
    'church_profiles', 'church_live_translation_settings'];
  const {rows: [state]} = await db.query('select ' + tables.map(table => `
    (select jsonb_agg(to_jsonb(t) order by to_jsonb(t)) from ${table} t) as "${table}"`).join(','));
  const {rows: audit} = await db.query('select event,app_version from public.account_deletion_audit order by id');
  return {...state, audit};
}

const verified = ['verify', 'data'];
const both = [...verified, 'auth'];
const denied = [401, {ok: false, error: 'unauthorized'}, ['verify'], []];
const audit = {event: 'account_deletion', app_version: '0.3.0 (363)'};

for (const [scenario, fault, step, calls, log] of [
  ['A-19 rolls back an audit trigger failure', 'data', 'data', verified, ['delete_account_data failed', 'P0001']],
  ['A-20 rolls back only the simulated Auth transaction', 'auth', 'auth', both, ['auth user deletion failed', 503]],
  ['A lost RPC response interrupts deletion between commits', 'lost-response', 'unknown', verified, ['delete-account unexpected error', 'Error']],
]) {
  test(scenario + ' and a fresh handler can finish safely', async t => {
    const db = await setup(t);
    const before = await snapshot(db);
    const dataOnly = {
      ...before,
      profiles: before.profiles.filter(r => r.id !== caller),
      prayers: before.prayers.filter(r => r.user_id !== caller),
      church_live_translation_settings: before.church_live_translation_settings.map(r => ({...r, created_by_profile_id: null})),
      audit: [audit],
    };
    assert.deepEqual(await request(db, 'mismatched'), denied);
    assert.deepEqual(await request(db, 'phone', fault), [500, {ok: false, error: 'deletion_failed', step}, calls, [log]]);
    const partial = fault === 'data' ? before : dataOnly;
    assert.deepEqual(await snapshot(db), partial);
    assert.deepEqual(await identify(db, 'phone'), {id: caller});
    assert.deepEqual(await identify(db, 'tablet'), {id: caller});

    // Explicit retry using another still-valid session. The second data call
    // succeeds without re-creating the profile. Each commit has its own audit.
    assert.deepEqual(await request(db, 'tablet'), [200, {ok: true}, both, []]);
    const done = {
      ...dataOnly,
      'auth.users': before['auth.users'].filter(r => r.id !== caller),
      'auth.sessions': before['auth.sessions'].filter(r => r.user_id !== caller),
      'billing_candidate.daily_usage': before['billing_candidate.daily_usage'].filter(r => r.account_id !== caller),
      audit: [...partial.audit, audit],
    };
    assert.deepEqual(await snapshot(db), done);
    for (const stale of ['phone', 'tablet']) assert.deepEqual(await request(db, stale), denied);
    assert.deepEqual(await identify(db, 'unrelated'), {id: other});
    assert.deepEqual(await snapshot(db), done);
  });
}
