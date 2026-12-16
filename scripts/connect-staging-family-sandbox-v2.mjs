import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { AppStoreServerAPIClient, Environment, SignedDataVerifier } from '@apple/app-store-server-library';
import { APP, BUNDLE, GROUP, checkAudience } from '../tests/sermon-normal-app-delivery/owner.mjs';
import { appleRootG3 } from '../tests/subscriptions/hosted-sandbox/appleRoot.ts';
import { makeToken } from './staging-apple-api-auth.mjs';
import { validateConfig } from './probe-apple-sandbox-api.mjs';

const route = 'https://axlfbhiedcrefyffmfvs.supabase.co/functions/v1/apple-staging-family-sandbox';
const appPath = '/v1/apps/' + APP;
const product = 'com.rfgforge.solapath.staging.family.monthly';
const appFields = 'name,bundleId,subscriptionStatusUrl,subscriptionStatusUrlVersion,subscriptionStatusUrlForSandbox,subscriptionStatusUrlVersionForSandbox';
const appReadPath = appPath + '?' + new URLSearchParams({ 'fields[apps]': appFields });
const catalogPath = '/v1/subscriptionGroups/22716149/subscriptions?limit=50';
const report = (status, fields = {}) => console.log(JSON.stringify({ status, ...fields }));
let step = 'verify_staging_scope';

async function connect(path, data) {
  const response = await fetch('https://api.appstoreconnect.apple.com' + path, {
    method: data ? 'PATCH' : 'GET', redirect: 'error', signal: AbortSignal.timeout(18000),
    headers: { Authorization: 'Bearer ' + makeToken(process.env), 'Content-Type': 'application/json' },
    body: data ? JSON.stringify({ data }) : undefined,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    const first = error.errors?.[0];
    report('STAGING_FAMILY_SANDBOX_CONNECT_ERROR', {
      http: response.status,
      code: typeof first?.code === 'string' && /^[a-z0-9._-]+$/i.test(first.code) ? first.code : null,
      pointer: typeof first?.source?.pointer === 'string' && /^[a-z0-9_/-]+$/i.test(first.source.pointer) ? first.source.pointer : null,
    });
    throw Error('connect_http_' + response.status);
  }
  if (data) return;
  const raw = await response.text();
  assert(Buffer.byteLength(raw) < 1500000, 'connect_response_too_large');
  return JSON.parse(raw);
}

async function list(path) {
  const response = await connect(path);
  assert(Array.isArray(response.data) && !response.links?.next, 'incomplete_inventory');
  return response.data;
}

async function bounded(task) {
  let timer;
  try {
    return await Promise.race([task, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('apple_timeout')), 14000);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const [app, groups, testers, products] = await Promise.all([
    connect(appReadPath), list(appPath + '/betaGroups?limit=200'),
    list('/v1/betaGroups/' + GROUP + '/betaTesters?limit=200'), list(catalogPath),
  ]);
  const audience = checkAudience(app.data, groups, testers);
  assert(products.length === 1 && products[0].id === '6848367423' && products[0].attributes?.productId === product,
    'unexpected_staging_catalog');
  assert(!app.data.attributes.subscriptionStatusUrl, 'unexpected_production_route');
  const configured = app.data.attributes.subscriptionStatusUrlForSandbox;
  assert(!configured || configured === route, 'unexpected_existing_staging_route');

  step = 'check_receiver';
  const health = await fetch(route, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(15000) });
  assert.equal(health.status, 405, 'unexpected_receiver_health_status');

  step = 'save_v2_sandbox_route';
  let patchError;
  if (configured !== route || app.data.attributes.subscriptionStatusUrlVersionForSandbox !== 'V2') {
    try {
      await connect(appPath, {
        type: 'apps', id: APP, attributes: { subscriptionStatusUrlForSandbox: route, subscriptionStatusUrlVersionForSandbox: 'V2' },
      });
    } catch (error) {
      patchError = error;
    }
  }
  let updated;
  for (let attempt = 0; attempt < 5; attempt++) {
    updated = await connect(appReadPath);
    const attrs = updated.data?.attributes;
    assert(updated.data?.id === APP && attrs?.bundleId === BUNDLE, 'wrong_staging_app_readback');
    assert((attrs.subscriptionStatusUrl ?? null) === (app.data.attributes.subscriptionStatusUrl ?? null),
      'production_url_changed');
    if (attrs.subscriptionStatusUrl) {
      assert(attrs.subscriptionStatusUrlVersion === app.data.attributes.subscriptionStatusUrlVersion,
        'production_version_changed');
    }
    if (attrs.subscriptionStatusUrlForSandbox === route && attrs.subscriptionStatusUrlVersionForSandbox === 'V2') break;
    await wait(2000);
  }
  const attrs = updated.data.attributes;
  if (attrs.subscriptionStatusUrlForSandbox !== route || attrs.subscriptionStatusUrlVersionForSandbox !== 'V2') {
    report('STAGING_FAMILY_SANDBOX_ROUTE_READBACK', {
      sandboxUrlMatches: attrs.subscriptionStatusUrlForSandbox === route,
      sandboxVersion: ['V1', 'V2'].includes(attrs.subscriptionStatusUrlVersionForSandbox) ? attrs.subscriptionStatusUrlVersionForSandbox : null,
      productionUrlSet: Boolean(attrs.subscriptionStatusUrl),
    });
    if (patchError) throw patchError;
    throw Error('sandbox_route_unconfirmed');
  }
  report('STAGING_FAMILY_SANDBOX_V2_ROUTE_VERIFIED', { appId: APP, testerCount: audience.testerCount, route });

  step = 'apple_request_test';
  const credentials = validateConfig(process.env);
  const root = Buffer.from(appleRootG3, 'base64');
  const sha = value => createHash('sha256').update(value).digest('hex');
  assert.equal(sha(root), '63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179');
  const api = new AppStoreServerAPIClient(credentials.privateKey, credentials.keyId, credentials.issuerId, BUNDLE, Environment.SANDBOX);
  const verifier = new SignedDataVerifier([root], true, Environment.SANDBOX, BUNDLE, undefined);
  const test = await bounded(api.requestTestNotification());
  assert(typeof test?.testNotificationToken === 'string' && test.testNotificationToken.length > 0,
    'missing_apple_test_token');
  report('STAGING_FAMILY_SANDBOX_TEST_REQUESTED', { requests: 1 });

  step = 'apple_test_readback';
  for (let attempt = 0; attempt < 8; attempt++) {
    let result;
    try { result = await bounded(api.getTestNotificationStatus(test.testNotificationToken)); }
    catch (error) {
      if (![404, 429, 500, 503].includes(error?.httpStatusCode) && error?.message !== 'apple_timeout') throw error;
    }
    if (result?.sendAttempts?.some(item => item.sendAttemptResult === 'SUCCESS')) {
      assert(typeof result.signedPayload === 'string', 'missing_test_signed_payload');
      const notification = await bounded(verifier.verifyAndDecodeNotification(result.signedPayload));
      assert(notification.notificationType === 'TEST' && notification.version === '2.0' &&
        notification.data?.bundleId === BUNDLE && notification.data?.environment === 'Sandbox' &&
        (notification.data?.appAppleId == null || notification.data.appAppleId === Number(APP)),
        'unexpected_signed_staging_test');
      report('STAGING_FAMILY_SANDBOX_TEST_DELIVERED', {
        notificationUUID: notification.notificationUUID,
        receiptHash: sha(result.signedPayload),
        signedAt: new Date(notification.signedDate).toISOString(),
        sendResult: 'SUCCESS',
      });
      return;
    }
    await wait(9000);
  }
  report('STAGING_FAMILY_SANDBOX_TEST_PENDING', { requests: 1 });
}

main().catch(error => {
  const status = error?.httpStatusCode;
  const apiError = error?.apiError;
  report('STAGING_FAMILY_SANDBOX_ROUTE_STOPPED', {
    step,
    reason: /^[a-z0-9_]+$/.test(error?.message ?? '') ? error.message : 'verification_or_transport_error',
    ...(Number.isInteger(status) && status >= 400 && status < 600 ? { appleHttpStatus: status } : {}),
    ...(Number.isInteger(apiError) && apiError >= 4000000 && apiError <= 5999999 ? { appleErrorCode: apiError } : {}),
  });
  process.exitCode = 1;
});
