// Historical offline A-18–A-20 legacy handler checks. The client below models the two separate
// commits. It cannot prove SQL rollback, cascades, session invalidation or UI retry.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {Script} from 'node:vm';
import ts from 'typescript';

// Compile only the pinned historical handler; paired-runtime.test.mjs covers the customer route. No live environment, network, real Supabase
// client or runtime listener is provided. Request values never become code.
const path = new URL('./release-host/customer-closure/legacy-delete-account.ts', import.meta.url);
const {outputText} = ts.transpileModule(readFileSync(path, 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
});
const script = new Script(outputText, {filename: 'delete-account/index.ts'});
const caller = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
const env = {SUPABASE_URL: 'https://offline.invalid', SUPABASE_SERVICE_ROLE_KEY: 'fake-admin-key'};
const verify = ['getUser', 'fake-bearer'];
const removeData = (version = 'unknown') =>
  ['rpc', 'delete_account_data', {p_user_id: caller, p_app_version: version}];
const removeAuth = ['deleteUser', caller];

function fixture() {
  const calls = [], logs = [];
  const profiles = new Set([caller, other]), users = new Set([caller, other]);
  const client = {
    auth: {
      async getUser(token) {
        calls.push(['getUser', token]);
        const user = token === verify[1] && users.has(caller) ? {id: caller} : null;
        return {data: {user}, error: null};
      },
      admin: {
        async deleteUser(id) {
          calls.push(['deleteUser', id]);
          users.delete(id);
          return {error: null};
        },
      },
    },
    async rpc(name, args) {
      calls.push(['rpc', name, structuredClone(args)]);
      profiles.delete(args.p_user_id);
      return {error: null};
    },
  };
  let handler;
  script.runInNewContext({
    exports: {}, Response, Error,
    console: {error: (...args) => logs.push(args)},
    Deno: {env: {get: key => env[key]}, serve: fn => {handler = fn;}},
    require(id) {
      if (id === 'jsr:@supabase/functions-js/edge-runtime.d.ts') return {};
      assert.equal(id, 'npm:@supabase/supabase-js@2');
      return {createClient(url, key, options) {
        assert.equal(url, env.SUPABASE_URL);
        assert.equal(key, env.SUPABASE_SERVICE_ROLE_KEY);
        assert.deepEqual(structuredClone(options.auth), {persistSession: false, autoRefreshToken: false});
        return client;
      }};
    },
  }, {contextCodeGeneration: {strings: false, wasm: false}});

  async function invoke({method = 'POST', authorization = 'Bearer fake-bearer',
    body = JSON.stringify({appVersion: 'offline', userId: other, p_user_id: other})} = {}) {
    const request = new Request(env.SUPABASE_URL + '/delete-account', {
      method, headers: authorization ? {Authorization: authorization} : {},
      body: method === 'POST' ? body : undefined,
    });
    const response = await handler(request);
    const text = await response.text();
    return [response.status, text ? JSON.parse(text) : null];
  }
  return {invoke, client, calls, logs, profiles, users};
}

const failure = step => [500, {ok: false, error: 'deletion_failed', step}];
const denied = [401, {ok: false, error: 'unauthorized'}];
const success = [200, {ok: true}];

test('preflight, unsupported methods and missing authorization never reach the admin client', async () => {
  const f = fixture();
  assert.deepEqual(await f.invoke({method: 'OPTIONS'}), [200, null]);
  for (const method of ['GET', 'PUT', 'DELETE']) {
    assert.deepEqual(await f.invoke({method}), [405, {ok: false, error: 'method_not_allowed'}]);
  }
  assert.deepEqual(await f.invoke({authorization: ''}), denied);
  assert.deepEqual(f.calls, []);
});

test('an identity lookup error or a missing user prevents both deletion steps', async () => {
  for (const result of [{data: {user: {id: other}}, error: {status: 401}}, {data: {user: null}, error: null}]) {
    const f = fixture();
    f.client.auth.getUser = async token => {f.calls.push(['getUser', token]); return result;};
    assert.deepEqual(await f.invoke(), denied);
    assert.deepEqual(f.calls, [verify]);
  }
});

test('a verified caller can only delete their own account, even with conflicting body IDs', async () => {
  const f = fixture();
  assert.deepEqual(await f.invoke(), success);
  assert.deepEqual(f.calls, [verify, removeData(), removeAuth]);
  assert.deepEqual([...f.profiles], [other]);
  assert.deepEqual([...f.users], [other]);
  assert.deepEqual(await f.invoke(), denied);
  assert.deepEqual(f.calls, [verify, removeData(), removeAuth, verify]);
});

test('the handler waits for each separate operation before reporting success', async () => {
  const f = fixture();
  const data = Promise.withResolvers(), auth = Promise.withResolvers();
  const tick = () => new Promise(resolve => setImmediate(resolve));
  f.client.rpc = () => {f.calls.push('data'); return data.promise;};
  f.client.auth.admin.deleteUser = () => {f.calls.push('auth'); return auth.promise;};
  const result = f.invoke().then(value => {f.calls.push('response'); return value;});
  await tick();
  assert.deepEqual(f.calls, [verify, 'data']);
  data.resolve({error: null});
  await tick();
  assert.deepEqual(f.calls, [verify, 'data', 'auth']);
  auth.resolve({error: null});
  assert.deepEqual(await result, success);
  assert.deepEqual(f.calls, [verify, 'data', 'auth', 'response']);
});

test('the RPC receives bounded version metadata, with a fallback for unreadable input', async () => {
  for (const [body, version] of [[JSON.stringify({appVersion: 'v'.repeat(80)}), 'unknown'],
    ...['0.3.0 (363)', '1.0 (1)', '1.0.2 (2.3.4)'].map(v=>[JSON.stringify({appVersion:v}),v]),
    ...[undefined, null, '0.3.0 (363) private', 'person@example.invalid', '1.2 (3)\n', '1.2 (003) extra', '5551234567', 'stage-deadbeef-1234-1234', '1.2 (123456789)', {}, ['1.2 (3)']].map(v=>[JSON.stringify({appVersion:v}),'unknown']),
    ['{', 'unknown'], ['{"appVersion":123}', 'unknown']]) {
    const f = fixture();
    assert.deepEqual(await f.invoke({body}), success);
    assert.deepEqual(f.calls, [verify, removeData(version), removeAuth]);
  }
});

test('data failure stops before Auth deletion and a fresh request can retry both steps', async () => {
  const f = fixture();
  const rpc = f.client.rpc;
  f.client.rpc = async (name, args) => {
    f.calls.push(['rpc', name, structuredClone(args)]);
    return {error: {code: 'P0001', message: 'private detail'}};
  };
  assert.deepEqual(await f.invoke(), failure('data'));
  assert.deepEqual(f.calls, [verify, removeData()]);
  assert.deepEqual([...f.users], [caller, other]);
  assert.deepEqual(f.logs, [['delete_account_data failed', 'P0001']]);
  f.client.rpc = rpc;
  assert.deepEqual(await f.invoke(), success);
  assert.deepEqual(f.calls, [verify, removeData(), verify, removeData(), removeAuth]);
});

test('Auth failure after data commit allows an explicit retry without recreating the profile', async () => {
  const f = fixture();
  const deleteUser = f.client.auth.admin.deleteUser;
  f.client.auth.admin.deleteUser = async id => {
    f.calls.push(['deleteUser', id]);
    return {error: {status: 503, message: 'private detail'}};
  };
  assert.deepEqual(await f.invoke(), failure('auth'));
  assert.deepEqual(f.calls, [verify, removeData(), removeAuth]);
  assert.deepEqual([...f.profiles], [other]);
  assert.deepEqual([...f.users], [caller, other]);
  assert.deepEqual(f.logs, [['auth user deletion failed', 503]]);
  f.client.auth.admin.deleteUser = deleteUser;
  assert.deepEqual(await f.invoke(), success);
  assert.deepEqual(f.calls, [verify, removeData(), removeAuth, verify, removeData(), removeAuth]);
  assert.deepEqual([...f.profiles], [other]);
  assert.deepEqual([...f.users], [other]);
});

test('unexpected exceptions return an unconfirmed outcome and never leak exception details', async () => {
  for (const step of ['data', 'auth']) {
    const f = fixture();
    const fail = async () => {throw new Error('private detail');};
    if (step === 'data') f.client.rpc = fail;
    else f.client.auth.admin.deleteUser = fail;
    assert.deepEqual(await f.invoke(), failure('unknown'));
    assert.deepEqual(f.calls, step === 'data' ? [verify] : [verify, removeData()]);
    assert.deepEqual(f.logs, [['delete-account unexpected error', 'Error']]);
  }
});

