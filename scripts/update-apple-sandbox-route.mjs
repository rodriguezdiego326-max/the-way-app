import {writeFileSync, mkdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {makeToken} from './staging-apple-api-auth.mjs';

export const appId = '6803636196';
export const previousSandbox = 'https://tmdozaxdvammarxsxjai.supabase.co/functions/v1/apple-sandbox-notifications';
export const stagingSandbox = 'https://axlfbhiedcrefyffmfvs.supabase.co/functions/v1/apple-sandbox-lifecycle';
const bundleId = 'com.rfgforge.solapath';

function readApp(response) {
  const {data} = response ?? {};
  const a = data?.attributes;
  if (data?.type !== 'apps' || data.id !== appId || a?.bundleId !== bundleId || a.name !== 'SOLAPATH' ||
      !Object.hasOwn(a, 'subscriptionStatusUrl') || !Object.hasOwn(a, 'subscriptionStatusUrlVersion') ||
      a.subscriptionStatusUrlVersionForSandbox !== 'V2') {
    throw Error('unexpected_apple_app_or_version');
  }
  return {sandbox: a.subscriptionStatusUrlForSandbox, production: a.subscriptionStatusUrl,
    productionVersion: a.subscriptionStatusUrlVersion};
}

export async function updateSandboxRoute(api) {
  const before = readApp(await api('GET'));
  if (before.sandbox !== previousSandbox && before.sandbox !== stagingSandbox) {
    throw Error('unexpected_existing_sandbox_url');
  }
  if (before.sandbox === stagingSandbox) return {changed: false, confirmed: true};

  const patch = {data: {type: 'apps', id: appId, attributes: {
    subscriptionStatusUrlForSandbox: stagingSandbox,
    subscriptionStatusUrlVersionForSandbox: 'V2',
  }}};
  let patchError;
  try { await api('PATCH', patch); } catch (error) { patchError = error; }

  const after = readApp(await api('GET'));
  if (after.production !== before.production || after.productionVersion !== before.productionVersion) {
    throw Error('production_setting_changed_during_readback');
  }
  if (after.sandbox === stagingSandbox) return {changed: true, confirmed: true};
  if (patchError) throw patchError;
  throw Error('sandbox_update_unconfirmed');
}

export function appleErrorMetadata(payload) {
  const reported = payload?.errors?.[0];
  const code = reported?.code;
  const pointer = reported?.source?.pointer;
  return {
    ...(typeof code === 'string' && /^(ENTITY_ERROR|STATE_ERROR)(\.[A-Z_]{1,35}){0,3}$/.test(code) ? {appleCode: code} : {}),
    ...([
      '/data/attributes/subscriptionStatusUrlForSandbox',
      '/data/attributes/subscriptionStatusUrlVersionForSandbox',
    ].includes(pointer) ? {applePointer: pointer} : {}),
  };
}

async function main() {
  const token = makeToken(process.env);
  const api = async (method, body) => {
    const response = await fetch('https://api.appstoreconnect.apple.com/v1/apps/' + appId, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
      headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
      body: body && JSON.stringify(body),
    });
    if (!response.ok) {
      const error = Error('apple_' + method.toLowerCase() + '_http_' + response.status);
      const detail = await response.json().catch(() => null);
      throw Object.assign(error, appleErrorMetadata(detail));
    }
    return method === 'GET' ? response.json() : null;
  };
  const result = await updateSandboxRoute(api);
  const receipt = {
    status: 'APPLE_SANDBOX_ROUTE_VERIFIED', appId, version: 'V2',
    sourceCommit: process.env.CM_COMMIT, sandboxUrl: stagingSandbox, ...result,
  };
  mkdirSync('out/apple-sandbox-route', {recursive: true});
  const payload = JSON.stringify(receipt) + '\n';
  writeFileSync('out/apple-sandbox-route/result.json', payload);
  process.stdout.write(payload);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    const reason = /^(apple_[a-z]+_http_[1-5][0-9]{2}|unexpected_apple_app_or_version|unexpected_existing_sandbox_url|production_setting_changed_during_readback|sandbox_update_unconfirmed)$/.test(error.message)
      ? error.message
      : 'apple_configuration_check_failed';
    console.error(JSON.stringify({
      status: 'APPLE_SANDBOX_ROUTE_STOPPED', reason,
      ...(error.appleCode ? {appleCode: error.appleCode} : {}),
      ...(error.applePointer ? {applePointer: error.applePointer} : {}),
    }));
    process.exitCode = 1;
  });
}
