// Local staging guard. Synthetic claims model a bearer that already passed
// getUser. The session decision runs through the actual candidate14 RPC.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import ts from 'typescript';
import {openFixture, read} from './isolated-ledger-fixture.mjs';

const {outputText, diagnostics} = ts.transpileModule(read('./staging-deletion/verify-active.ts'), {
  compilerOptions: {module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022},
  reportDiagnostics: true,
});
assert.deepEqual(diagnostics, []);
const {verifyActive} = await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));
const [actor, other, phone, tablet, unrelated] = [1,2,3,4,5].map(n => '75000000-0000-4000-8000-00000000000' + n);
const bearer = claims => ['e30', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'synthetic'].join('.');
const token = bearer({sub: actor, session_id: phone});

test('The guard rejects malformed claims and mismatched Auth identities before the RPC', async () => {
  const calls = [];
  const admin = {async rpc(...args) { calls.push(args); return {data: true, error: null}; }};
  for (const value of [
    '', null, 'opaque', 'e30.A.sig', 'e30.bm90IGpzb24.sig', token + '.extra', 'Bearer ' + token,
    token.replace(/^[^.]+/, ''), token.replace(/[^.]+$/, ''), bearer(null), bearer({session_id: phone}),
    bearer({sub: actor}), bearer({sub: other, session_id: phone}), bearer({sub: actor, session_id: [phone]}),
    bearer({sub: actor, session_id: 'invalid'}), bearer({sub: actor, user_metadata: {session_id: phone}}),
  ]) assert.equal(await verifyActive(admin, value, actor), false);
  assert.equal(await verifyActive(admin, bearer({sub: 'bad', session_id: phone}), 'bad'), false);
  assert.deepEqual(calls, []);
});

test('Only an explicit successful boolean from the service RPC permits deletion', async () => {
  const calls = [];
  for (const response of [
    null, undefined, {data: true}, {data: true, error: {code: '42501'}},
    ...[null, false, 'true', 1, [true], {active: true}].map(data => ({data, error: null})),
    new Error('Synthetic transport failure'), {data: true, error: null},
  ]) {
    const admin = {async rpc(...args) {
      calls.push(args);
      if (response instanceof Error) throw response;
      return response;
    }};
    assert.equal(await verifyActive(admin, token, actor), response?.data === true && response?.error === null);
    assert.deepEqual(calls.splice(0), [['billing_check_active_session', {p_account: actor, p_session: phone}]]);
  }
});

test('A retained bearer fails after sign-out even if Auth still returns its user and another session is active', async t => {
  const db = await openFixture();
  t.after(() => db.close());
  await db.query('insert into auth.users(id) values($1),($2)', [actor, other]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$2),($3,$2),($4,$5)',
    [phone, actor, tablet, unrelated, other]);
  const decisions = [];
  const admin = {
    auth: {async getUser() { return {data: {user: {id: actor}}, error: null}; }},
    async rpc(name, {p_account, p_session}) {
      const result = await db.transaction(async tx => {
        await tx.exec('set local role service_role');
        return tx.query('select public.billing_check_active_session(p_account => $1, p_session => $2) as active',
          [p_account, p_session]);
      });
      const data = result.rows[0].active;
      decisions.push([name, p_account, p_session, data]);
      return {data, error: null};
    },
  };
  async function check(value, session, expected) {
    const {data: {user}, error} = await admin.auth.getUser(value);
    assert.equal(error, null);
    assert.equal(await verifyActive(admin, value, user.id), expected);
    // Guard exceptions also return false. Require a real result from the bridge.
    assert.deepEqual(decisions.splice(0), [['billing_check_active_session', actor, session, expected]]);
  }
  await check(token, phone, true);
  await check(bearer({sub: actor, session_id: unrelated}), unrelated, false);
  await db.query('delete from auth.sessions where id=$1', [phone]);
  await check(token, phone, false);
  const remaining = bearer({sub: actor, session_id: tablet});
  await check(remaining, tablet, true);
  await db.query("update auth.sessions set not_after=now()-interval '1 minute' where id=$1", [tablet]);
  await check(remaining, tablet, false);
  await db.query('update auth.sessions set not_after=null where id=$1', [tablet]);
  await db.query("update auth.users set banned_until=now()+interval '1 hour' where id=$1", [actor]);
  await check(remaining, tablet, false);
  await db.query('update auth.users set banned_until=null,deleted_at=now() where id=$1', [actor]);
  await check(remaining, tablet, false);
});
