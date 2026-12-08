// Read-only sandbox authentication probe. No production endpoint, writes or
// purchase APIs. Never print credentials, signed payloads or response bodies.
import { AppStoreServerAPIClient, Environment } from '@apple/app-store-server-library';
import { createPrivateKey } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const bundleId = 'com.rfgforge.solapath';
export function validateConfig(env) {
  const issuerId = env.SOLAPATH_IAP_ISSUER_ID;
  const keyId = env.SOLAPATH_IAP_KEY_ID;
  const privateKey = env.SOLAPATH_IAP_PRIVATE_KEY;
  if (typeof issuerId !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(issuerId) ||
      typeof keyId !== 'string' || !/^[A-Z0-9]{10}$/.test(keyId) ||
      typeof privateKey !== 'string' || privateKey.length > 4096 ||
      !/^-----BEGIN PRIVATE KEY-----\r?\n[\s\S]+\r?\n-----END PRIVATE KEY-----\s*$/.test(privateKey)) {
    throw new Error('invalid_credential_configuration');
  }
  try {
    const key = createPrivateKey(privateKey);
    if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') throw new Error();
  } catch { throw new Error('invalid_credential_configuration'); }
  return { issuerId, keyId, privateKey };
}
export async function probeSandbox(env, {makeClient = c => new AppStoreServerAPIClient(c.privateKey, c.keyId, c.issuerId, bundleId, Environment.SANDBOX), now = Date.now} = {}) {
  let config;
  try { config = validateConfig(env); }
  catch { return { status: 'invalid_configuration' }; }
  try {
    const client = makeClient(config);
    const endDate = now() - 1000;
    const startDate = endDate - 3600000;
    if (!Number.isSafeInteger(endDate) || startDate <= 0) return { status: 'invalid_clock' };
    // One read-only page; no pagination, no individual transaction lookup.
    const response = await client.getNotificationHistory(null, { startDate, endDate });
    if (!response || !Array.isArray(response.notificationHistory) || typeof response.hasMore !== 'boolean') {
      return { status: 'unexpected_response' };
    }
    // Even an empty history confirms the credentials were accepted.
    return { status: 'authenticated', environment: 'Sandbox' };
  } catch (e) {
    const httpStatus = e?.httpStatusCode;
    if (httpStatus === 401) return { status: 'authentication_rejected', httpStatus };
    if (httpStatus === 404) return { status: 'account_or_resource_not_found', httpStatus };
    if (httpStatus === 429) return { status: 'rate_limited', httpStatus };
    if (Number.isInteger(httpStatus) && httpStatus >= 400 && httpStatus <= 599) return { status: 'apple_request_failed', httpStatus };
    return { status: 'connection_or_sdk_failure' };
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await probeSandbox(process.env);
  console.log(JSON.stringify(result));
  process.exitCode = result.status === 'authenticated' ? 0 : 1;
}
