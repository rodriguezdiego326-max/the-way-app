import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { parse } from 'yaml';
import { build as viteBuild } from 'vite';
import { configuration, origin, restrictedFetch, SIGN_IN_BRANCH, SIGN_IN_FIXTURES, stagingWebOptions } from './build-staging-ios.mjs';
import { STAGING_PUBLISHABLE_KEY } from './run-staging-expired-token-ci.mjs';

const [email] = Object.keys(SIGN_IN_FIXTURES);
const other = 'unapproved-family-expiry@example.invalid';
const user = { email, id: SIGN_IN_FIXTURES[email] };
const profile = `${origin}/rest/v1/profiles?select=*&id=eq.${user.id}`;
const auth = `${origin}/auth/v1/`;
const post = data => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });

test('the signed Staging checkout uses TestFlight Sandbox and validates the returned transaction', () => {
  const plugin = readFileSync('plugins/apple-subscriptions/ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift', 'utf8');
  assert.match(plugin, /Bundle\.main\.bundleIdentifier == "com\.rfgforge\.solapath\.staging"\s*&&\s*\(Bundle\.main\.object\(forInfoDictionaryKey: "SolapathStagingFamilySandboxCheckout"\) as\? Bool\) == true/);
  assert.match(plugin, /guard !stagingCheckout \|\| \(mode == "standard" && token == stagingAccountToken\)/);
  assert.match(plugin, /guard familyTest == customerFamilyCompiled,\s*!familyTest \|\| \(customerFamilyEnabled && mode == "standard" &&\s*id == "com\.rfgforge\.solapath\.family\.monthly" && token == stagingAccountToken\)/);
  assert.match(plugin, /else if !stagingCheckout && !familyTest \{\s*try await requireSandbox\(\)/);
  assert.match(plugin, /private let customerFamilyCompiled = false/);
  assert.match(plugin, /transaction\.environment == \.sandbox/);
  assert.match(plugin, /transaction\.appAccountToken == token, transaction\.productID == id/);
});

test('Staging StoreKit actions use the dedicated account and wait for verified receipts', async () => {
  const options = stagingWebOptions('sb_publishable_fixture_only', 'dist', {signIn: true});
  const traceKey = '__solapathOfflineRestoreTrace';
  const fixture = {
    name: 'offline-staging-restore',
    enforce: 'pre',
    resolveId(id) {
      if (id === '@/lib/supabase' || id === '@capacitor/core') return '\0' + id;
    },
    load(id) {
      if (id === '\0@capacitor/core') return `
        const trace = () => globalThis.${traceKey};
        export const Capacitor = { getPlatform: () => 'ios' };
        export const registerPlugin = () => ({
          transactions: async () => { trace().calls.push('refresh'); return {transactions: []}; },
          restore: async input => {
            trace().calls.push(['restore', input]);
            if (trace().switchAccount) trace().account = 'wrong-account';
            return {transactions: trace().samples};
          },
          finish: async input => trace().calls.push(['finish', input]),
          stagingRefund: async input => {
            trace().calls.push(['refund', input]);
            if (trace().switchAccount) trace().account = 'wrong-account';
            return {status: trace().refundStatus};
          },
          purchase: async input => {
            if (!trace().purchaseResult) throw Error('Restore must never launch a purchase');
            trace().calls.push(['purchase', input]);
            return trace().purchaseResult;
          },
        });
      `;
      if (id === '\0@/lib/supabase') return `
        const trace = () => globalThis.${traceKey};
        export const supabase = {
          auth: { getSession: async () => ({
            data: { session: { user: { id: trace().account }, access_token: 'offline-session' } }, error: null,
          }) },
          functions: { invoke: async (name, options) => {
            trace().calls.push(['verify', name, options]);
            if (trace().rejectReceipt) return {data: null, error: {context: new Response(null, {status: 409})}};
            if (trace().failVerification) return {data: null, error: new Error('no acknowledgment')};
            return { data: { status: 'verified', environment: 'Sandbox', transactionId: '123',
              productId: 'com.rfgforge.solapath.staging.family.monthly' }, error: null };
          } },
        };
      `;
    },
  };
  const result = await viteBuild({
    ...options, configFile: false, logLevel: 'silent', plugins: [...options.plugins, fixture],
    build: {write: false, lib: {entry: 'src/lib/stagingFamilySandboxCheckout.ts', formats: ['es']}},
  });
  const chunk = (Array.isArray(result) ? result : [result]).flatMap(item => item.output)
    .find(asset => asset.type === 'chunk' && asset.isEntry);
  assert.ok(chunk);
  const client = await import('data:text/javascript;base64,' + Buffer.from(chunk.code).toString('base64'));
  assert.equal(client.stagingFamilyCheckoutEnabled, true);
  const trace = {account: user.id, samples: [], calls: [], switchAccount: false, failVerification: false, refundStatus: 'submitted'};
  globalThis[traceKey] = trace;
  try {
    assert.equal(await client.refreshStagingFamilyPurchase(), false);
    assert.deepEqual(trace.calls.splice(0), ['refresh']);
    assert.equal(await client.refreshStagingFamilyPurchase(true), false);
    assert.deepEqual(trace.calls.splice(0), [['restore', {accountToken: user.id}]]);
    trace.samples.push('fake.receipt.signature');
    assert.equal(await client.refreshStagingFamilyPurchase(true), true);
    assert.deepEqual(trace.calls.splice(0), [
      ['restore', {accountToken: user.id}],
      ['verify', 'apple-staging-family-checkout', {
        body: {signedTransaction: 'fake.receipt.signature'}, headers: {Authorization: 'Bearer offline-session'},
      }],
      ['finish', {transactionId: '123', accountToken: user.id}],
    ]);
    trace.failVerification = true;
    await assert.rejects(client.refreshStagingFamilyPurchase(true), /sandbox_receipt_verification_failed/);
    assert.deepEqual(trace.calls.splice(0).map(call => call[0]), ['restore', 'verify']);
    trace.switchAccount = true;
    await assert.rejects(client.refreshStagingFamilyPurchase(true), /staging_account_required/);
    assert.deepEqual(trace.calls.splice(0), [['restore', {accountToken: user.id}]]);
    await assert.rejects(client.requestStagingFamilyRefund(), /staging_account_required/);
    assert.deepEqual(trace.calls, []);
    trace.account = user.id;
    await assert.rejects(client.requestStagingFamilyRefund(), /staging_account_required/);
    assert.deepEqual(trace.calls.splice(0), [['refund', {accountToken: user.id}]]);
    trace.account = user.id;
    trace.switchAccount = false;
    assert.equal(await client.requestStagingFamilyRefund(), 'submitted');
    trace.refundStatus = 'cancelled';
    assert.equal(await client.requestStagingFamilyRefund(), 'cancelled');
    assert.deepEqual(trace.calls.splice(0), [['refund', {accountToken: user.id}], ['refund', {accountToken: user.id}]]);

    trace.failVerification = false;
    const purchase = ['purchase', {
      productId: 'com.rfgforge.solapath.staging.family.monthly', accountToken: user.id, mode: 'standard',
    }];
    trace.purchaseResult = {status: 'restore_required'};
    assert.equal(await client.purchaseStagingFamily(), 'restore_required');
    assert.deepEqual(trace.calls.splice(0), [purchase]);

    trace.purchaseResult = {status: 'purchased', transactionId: '123', signedTransaction: 'fake.receipt.signature'};
    trace.rejectReceipt = true;
    assert.equal(await client.purchaseStagingFamily(), 'restore_required');
    assert.deepEqual(trace.calls.splice(0).map(call => call[0]), ['purchase', 'verify']);

    trace.rejectReceipt = false;
    assert.equal(await client.purchaseStagingFamily(), 'verified');
    assert.deepEqual(trace.calls.splice(0).map(call => call[0]), ['purchase', 'verify', 'finish']);
  } finally {
    delete globalThis[traceKey];
  }
});

test('the sign-in workflow is manual, scoped to Staging and capped to 35 minutes', () => {
  const job = parse(readFileSync('codemagic.yaml', 'utf8')).workflows['solapath-ios-staging-signin'];
  assert.equal(job.instance_type, 'mac_mini_m2');
  assert.equal(job.environment.xcode, '27.2');
  assert.equal(job.max_build_duration, 35);
  assert.equal(job.environment.groups, undefined);
  assert.equal(job.environment.vars.SOLAPATH_STAGING_APPLE_ID, '6845691284');
  assert.equal(job.environment.ios_signing.bundle_identifier, 'com.rfgforge.solapath.staging');
  assert.equal(job.environment.vars.SOLAPATH_STAGING_PROJECT, new URL(origin).hostname.split('.')[0]);
  assert.ok(!job.triggering && !job.publishing);
  assert.deepEqual(job.artifacts, ['out/normal-app-delivery/*.json']);
  const env = { ...job.environment.vars, CM_BRANCH: SIGN_IN_BRANCH, SOLAPATH_STAGING_PUBLISHABLE_KEY: 'sb_publishable_fixture_only' };
  assert.equal(configuration(env, { signIn: true }), STAGING_PUBLISHABLE_KEY);
  const { SOLAPATH_STAGING_PUBLISHABLE_KEY: _builderKey, ...cleanEnv } = env;
  assert.equal(configuration(cleanEnv, { signIn: true }), STAGING_PUBLISHABLE_KEY);
  assert.throws(() => configuration(env), /Wrong staging identity/);
});

test('the sign-in package allows only the exact fixture accounts and bounded routes', async () => {
  const requests = [];
  const send = restrictedFetch(origin, async req => {
    requests.push(req);
    assert.equal(req.redirect, 'error');
    assert.equal(req.credentials, 'omit');
    return Response.json(req.url.includes('/token?') ? { user } : user);
  }, SIGN_IN_FIXTURES);
  const login = auth + 'token?grant_type=password';
  await send(login, post({ email, password: 'fixture' }));
  await send(auth + 'token?grant_type=refresh_token', post({ refresh_token: 'fixture' }));
  await send(auth + 'user');
  await send(profile);
  await send(auth + 'logout?scope=global', { ...post({}), headers: { Authorization: 'Bearer synthetic' } });
  assert.equal(requests.at(-1).url, auth + 'logout?scope=local');
  assert.equal(requests.at(-1).headers.get('Authorization'), 'Bearer synthetic');
  for (const [url, init] of [
    [login, post({ email: 'other@example.invalid', password: 'fixture' })],
    [login, post({ email, phone: 'fixture', password: 'fixture' })],
    [auth + 'signup', post({ email, password: 'fixture' })],
    [origin + '/functions/v1/delete-account', post({})],
    [origin + '/functions/v1/generate-sermon-insights', post({})],
    [origin + '/rest/v1/profiles?select=*'],
    [profile + '&or=(id.not.is.null)'],
    [profile, { method: 'PATCH', body: '{}' }],
    ['https://app.example.invalid/auth/v1/user'],
  ]) await assert.rejects(send(url, init), /request_denied/);
  assert.equal(requests.length, 5);
  await assert.rejects(send(login, post({ email: other, password: 'fixture' })), /request_denied/);
  const wrong = restrictedFetch(origin, async () => Response.json({ ...user, id: '00700000-0000-4000-8000-000000000001' }), SIGN_IN_FIXTURES);
  await assert.rejects(wrong(auth + 'user'), /fixture_required/);
});

test('overlapping identical fixture password requests share one response, while later attempts still send', async () => {
  const requests = [];
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const send = restrictedFetch(origin, async req => {
    requests.push(await req.json());
    await held;
    return Response.json({ user });
  }, SIGN_IN_FIXTURES);
  const login = auth + 'token?grant_type=password';
  const same = () => send(login, post({ email, password: 'fixture' }));
  const first = same();
  const duplicate = same();
  const different = send(login, post({ email, password: 'different' }));
  await new Promise(resolve => setImmediate(resolve));
  release();
  const responses = await Promise.all([first, duplicate, different]);
  assert.deepEqual(await Promise.all(responses.map(response => response.json())), [{user}, {user}, {user}]);
  assert.deepEqual(requests.map(body => body.password).sort(), ['different', 'fixture']);
  assert.deepEqual(await (await same()).json(), {user});
  assert.equal(requests.length, 3);
});

test('the real Today screen gets a local failure and retry without any hosted walk access', async () => {
  const send = restrictedFetch(origin, () => assert.fail('Unexpected hosted walk request'), SIGN_IN_FIXTURES);
  const route = `${origin}/rest/v1/walks?select=*&walk_date=eq.2026-12-15`;
  await assert.rejects(send(route + '&or=(id.not.is.null)'), /request_denied/);
  const client = createClient(origin, STAGING_PUBLISHABLE_KEY, {
    global: { fetch: send },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const loadWalk = () => client.from('walks').select('*').eq('walk_date', '2026-12-15').maybeSingle();
  assert.equal((await loadWalk()).error.code, 'staging_today_smoke_unavailable');
  const retry = await loadWalk();
  assert.equal(retry.error, null);
  assert.equal(retry.data.passage_reference, 'John 1:5');
  await assert.rejects(send(origin + '/rest/v1/walks', post({ passage_reference: 'John 1:5' })), /request_denied/);
  await assert.rejects(send(origin + '/rest/v1/walk_reflections?select=*'), /request_denied/);
});

test('the device build scopes Staging membership and Sandbox claim requests', async () => {
  const send = restrictedFetch(origin, req => Response.json({path:new URL(req.url).pathname}), SIGN_IN_FIXTURES);
  for (const name of ['get_my_staging_sandbox_membership','start_my_staging_family_expiry_test']) {
    const path = '/rest/v1/rpc/' + name;
    assert.deepEqual(await (await send(origin + path, post({}))).json(), {path});
  }
  const checkout = '/functions/v1/apple-staging-family-checkout';
  assert.deepEqual(await (await send(origin + checkout, post({ signedTransaction: 'fake.receipt.signature' }))).json(), {path: checkout});
  await assert.rejects(send(origin + checkout + '?override=true', post({})), /request_denied/);
  await assert.rejects(send(origin + '/functions/v1/apple-subscription-sandbox', post({})), /request_denied/);
  await assert.rejects(send(origin + '/rest/v1/rpc/billing_arm_staging_sandbox_membership', post({})), /request_denied/);
  assert.equal(Object.keys(SIGN_IN_FIXTURES).length, 1);
});


test('the packaged Membership client can read and start only the dedicated Staging expiry test', async () => {
  for (const signIn of [true, false]) {
    const options = stagingWebOptions('sb_publishable_fixture_only', 'dist', {signIn});
    const backend = {
      name: 'offline-staging-membership-fixture',
      resolveId(id) {
        if (id === '@/lib/supabase') return '\0offline-staging-membership-fixture';
      },
      load(id) {
        if (id !== '\0offline-staging-membership-fixture') return;
        return `
          const session = { data: { session: { user: { id: '${user.id}' } } }, error: null };
          const plan = {
            plan: 'free', familyAccess: false, deviceTestAvailable: true,
            expiresAt: '2026-12-16T19:36:05.064Z', evaluatedAt: '2026-12-16T21:30:00.000Z',
          };
          export const supabase = {
            auth: { getSession: async () => session },
            rpc(name) {
              if (!['get_my_staging_sandbox_membership', 'start_my_staging_family_expiry_test'].includes(name)) {
                throw new Error('Unexpected Membership request');
              }
              return { abortSignal: async () => ({ data: name === 'get_my_staging_sandbox_membership' ? (globalThis.__offlineStagingPlan ?? plan) : true, error: null }) };
            },
          };
        `;
      },
    };
    const result = await viteBuild({
      ...options,
      configFile: false,
      logLevel: 'silent',
      plugins: [...options.plugins, backend],
      build: {
        write: false,
        lib: { entry: 'src/lib/stagingSandboxPlan.ts', formats: ['es'], fileName: 'staging-membership-fixture' },
      },
    });
    const chunk = (Array.isArray(result) ? result : [result]).flatMap(item => item.output)
      .find(asset => asset.type === 'chunk' && asset.isEntry);
    assert.ok(chunk, 'Expected a compiled Membership entry');
    const compiled = await import('data:text/javascript;base64,' + Buffer.from(chunk.code).toString('base64'));
    const plan = await compiled.loadStagingSandboxPlan();
    assert.equal(plan?.deviceTestAvailable ?? null, signIn ? true : null);
    assert.equal(await compiled.startStagingFamilyExpiryTest(), signIn);
    if (!signIn) continue;
    const endsAt = Date.parse('2026-12-17T01:48:46Z');
    const iso = offset => new Date(endsAt + offset).toISOString();
    try {
      globalThis.__offlineStagingPlan = {
        plan: 'free', familyAccess: false, verifiedApplePurchase: true,
        expiresAt: iso(0), evaluatedAt: iso(1620), renewalCheckUntil: iso(30000),
      };
      const pending = await compiled.loadStagingSandboxPlan();
      assert.equal(pending?.familyAccess, false);
      assert.equal(pending?.renewalCheckUntil, iso(30000));
      assert.equal(compiled.stagingMembershipRecheckDelay(pending), 2000);
      globalThis.__offlineStagingPlan.evaluatedAt = iso(29500);
      assert.equal(compiled.stagingMembershipRecheckDelay(await compiled.loadStagingSandboxPlan()), 650);
      globalThis.__offlineStagingPlan.renewalCheckUntil = iso(30001);
      assert.equal(await compiled.loadStagingSandboxPlan(), null);
      globalThis.__offlineStagingPlan.renewalCheckUntil = iso(29000);
      assert.equal(await compiled.loadStagingSandboxPlan(), null);
      globalThis.__offlineStagingPlan.renewalCheckUntil = null;
      assert.equal(compiled.stagingMembershipRecheckDelay(await compiled.loadStagingSandboxPlan()), null);
      Object.assign(globalThis.__offlineStagingPlan, {plan: 'family', familyAccess: true, expiresAt: iso(300000)});
      assert.equal(compiled.stagingMembershipRecheckDelay(await compiled.loadStagingSandboxPlan()), 270650);
    } finally {
      delete globalThis.__offlineStagingPlan;
    }
  }
});
