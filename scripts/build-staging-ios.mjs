// For the manually selected, separate iOS staging target only. Do not import this
// module into the ordinary app. No project key, token or settings are logged.
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {STAGING_REF} from './verify-subscription-staging-anonymous.mjs';
import {STAGING_PUBLISHABLE_KEY} from './run-staging-expired-token-ci.mjs';

import {customerFixtureFetch} from '../tests/subscriptions/customer-device/customer-network.mjs';
import {personalExportOwners, personalExportColumns} from '../tests/subscriptions/customer-device/export-scope.mjs';
export const CUSTOMER_DEVICE_BRANCH = 'codex/solapath-staging-customer-device-20261220';

export const SIGN_IN_BRANCH = 'codex/staging-family-checkout-receipt-recovery';
export const SIGN_IN_FIXTURES = Object.freeze({ 'family-expiry-sandbox@example.invalid': '38bd8279-0a13-462b-9563-45d5c830ea5d' });

export const origin = 'https://' + STAGING_REF + '.supabase.co';
const prefix = 'solapath_staging_recovery_auth_';
const policy = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' " + origin + "; media-src 'self'; form-action 'none'; base-uri 'none'";
function requireSafe(condition, message) {
  if (!condition) throw new Error(message);
}

function authPrefix(signIn, customerDevice = false) {
  if (customerDevice) return 'solapath_staging_customer_auth_';
  return signIn ? 'solapath_staging_signin_auth_' : prefix;
}

export function configuration(env, {signIn = false, customerDevice = false} = {}) {
  requireSafe(!(signIn && customerDevice), 'Wrong staging identity');
  const branch = customerDevice ? CUSTOMER_DEVICE_BRANCH : signIn ? SIGN_IN_BRANCH : 'codex/ios-subscription-release-integration';
  requireSafe(env.CM_BRANCH === branch &&
    env.BUNDLE_ID === 'com.rfgforge.solapath.staging' &&
    env.SOLAPATH_STAGING_PROJECT === STAGING_REF &&
    STAGING_REF === 'axlfbhiedcrefyffmfvs', 'Wrong staging identity');
  requireSafe(!Object.keys(env).some(name => /^(VITE_|SUPABASE_)/.test(name)),
    'Rejecting shared client or server settings');
  // The sign-in check uses the same public Staging V2 key as its verified
  // Auth qualification. Legacy staging workflows keep their configured key.
  const key = (signIn || customerDevice) ? STAGING_PUBLISHABLE_KEY : env.SOLAPATH_STAGING_PUBLISHABLE_KEY;
  requireSafe(typeof key === 'string' && /^sb_publishable_[A-Za-z0-9_-]{12,300}$/.test(key),
    'Expected a staging publishable key');
  return key;
}

// Opaque publishable keys do not contain project claims. Verify acceptance at
// the single reviewed Auth origin. Only this read runs on the manual builder.
export async function checkKey(key, request) {
  const url = origin + '/auth/v1/settings';
  const read = apikey => request(url, {headers: {apikey}, redirect: 'error',
    credentials: 'omit', signal: AbortSignal.timeout(15000)});
  const control = await read('sb_publishable_invalid_staging_control');
  requireSafe(control.status === 401 && control.url === url && !control.redirected,
    'Staging Auth must reject the invalid-key control');
  const res = await read(key);
  requireSafe(res.status === 200 && res.url === url && !res.redirected &&
    (await res.json()).external?.email === true, 'Staging Auth rejected client configuration');
}

// Compiled as the first application import. Only local assets, disposable
// sessions, startup reads and the reviewed deletion endpoint may use fetch.
export function restrictedFetch(target, send, signInFixtures = null) {
  const passwordInFlight = new Map();
  let returnWalkFailure = true;
  return async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const get = req.method === 'GET';
    if (url.protocol === 'capacitor:' && url.host === 'localhost' && get) return send(req);
    let allow = false;
    const synthetic = /^[a-z0-9._+-]+@example\.invalid$/i;
    const address = email => typeof email === 'string' ? email.toLowerCase() : '';
    const signInId = email => signInFixtures && Object.hasOwn(signInFixtures, address(email))
      ? signInFixtures[address(email)] : null;
    let expectedUser = null;
    let passwordRequest = null;
    if (url.origin === target && !url.username && !url.password) {
      if (get) {
        // The normal Today screen gets a recoverable failure and then one generated reading.
        // This read is handled locally. No walk, reflection or provider request reaches Staging.
        if (signInFixtures && url.pathname === '/rest/v1/walks') {
          const date = url.searchParams.get('walk_date')?.match(/^eq\.(\d{4}-\d{2}-\d{2})$/)?.[1];
          if (url.searchParams.size !== 2 || url.searchParams.get('select') !== '*' || !date) {
            throw new Error('staging_ios_request_denied');
          }
          if (returnWalkFailure) {
            returnWalkFailure = false;
            return Response.json({ code: 'staging_today_smoke_unavailable', message: 'Generated walk unavailable' }, { status: 503 });
          }
          return Response.json([{
            id: '4af528e0-24d3-4ffa-aa57-6133ea38deea',
            walk_date: date,
            passage_reference: 'John 1:5',
            estimated_minutes: 5,
            reading_objective: null,
            observation_prompt: null,
            status: 'pending',
            started_at: null,
            finished_at: null,
            created_at: `${date}T00:00:00.000Z`,
          }]);
        }
        allow = ['/auth/v1/user', '/rest/v1/profiles'].includes(url.pathname);
        if (signInFixtures && url.pathname === '/rest/v1/profiles') {
          const ids = url.searchParams.getAll('id');
          allow = ids.length === 1 && Object.values(signInFixtures).some(id => ids[0] === 'eq.' + id) &&
            Array.from(url.searchParams.keys()).every(name => name === 'select' || name === 'id');
        }
      } else if (req.method === 'POST') {
        allow = signInFixtures ? url.pathname === '/auth/v1/logout' : ['/auth/v1/logout', '/functions/v1/delete-account'].includes(url.pathname);
        if (signInFixtures && !url.search && [
          '/rest/v1/rpc/get_my_staging_sandbox_membership',
          '/rest/v1/rpc/start_my_staging_family_expiry_test',
          '/functions/v1/apple-staging-family-checkout',
        ].includes(url.pathname)) allow = true;
        if (url.pathname === '/auth/v1/token') {
          const body = await req.clone().json();
          if (!body || typeof body !== 'object') throw new Error('staging_ios_request_denied');
          expectedUser = signInId(body.email);
          allow = !('phone' in body) && ((url.search === '?grant_type=refresh_token' &&
            typeof body.refresh_token === 'string') || (url.search === '?grant_type=password' &&
            (signInFixtures ? expectedUser !== null : synthetic.test(body.email)) && typeof body.password === 'string'));
          if (allow && expectedUser && url.search === '?grant_type=password') {
            passwordRequest = JSON.stringify([expectedUser, body.password]);
          }
        }
      }
    }
    if (!allow) throw new Error('staging_ios_request_denied');
    // The ordinary app uses the SDK's default logout scope. The sign-in check
    // only revokes the session created on this installation.
    const scopedRequest = signInFixtures && url.pathname === '/auth/v1/logout'
      ? new Request(target + '/auth/v1/logout?scope=local', {method: 'POST', headers: req.headers})
      : req;
    const outbound = new Request(scopedRequest, {redirect: 'error', credentials: 'omit'});
    let response;
    if (passwordRequest) {
      // Concurrent identical submissions for the test fixture should create one
      // session. Each SDK caller gets its own readable copy of that response.
      let pending = passwordInFlight.get(passwordRequest);
      if (!pending) {
        pending = Promise.resolve().then(() => send(outbound));
        passwordInFlight.set(passwordRequest, pending);
      }
      try {
        response = (await pending).clone();
      } finally {
        if (passwordInFlight.get(passwordRequest) === pending) passwordInFlight.delete(passwordRequest);
      }
    } else {
      response = await send(outbound);
    }
    if (response.ok && ['/auth/v1/token', '/auth/v1/user'].includes(url.pathname)) {
      const body = await response.clone().json();
      const user = url.pathname === '/auth/v1/token' ? body.user : body;
      const accepted = signInFixtures
        ? Boolean(signInId(user?.email)) && signInId(user.email) === user.id && (!expectedUser || user.id === expectedUser)
        : synthetic.test(user?.email) && user?.app_metadata?.solapath_fixture === 'deletion-v1';
      if (!accepted) {
        throw new Error('staging_ios_fixture_required');
      }
    }
    return response;
  };
}

export function stagingWebOptions(key, outDir = 'dist', {signIn = false, customerDevice = false} = {}) {
  requireSafe(!(signIn && customerDevice), 'Wrong staging identity');
  const lock = 'virtual:staging-ios-lock';
  const settings = {
    VITE_SUPABASE_URL: origin, VITE_SUPABASE_ANON_KEY: key,
    VITE_STAGING_FAMILY_EXPIRY_TEST: signIn ? 'true' : 'false',
    VITE_STAGING_FAMILY_SANDBOX_CHECKOUT: signIn ? 'true' : 'false',
    ...(customerDevice ? {VITE_SOLAPATH_ACCOUNT_EXPORT: 'v9'} : {}),
    VITE_ENCODER_GATEWAY_ENABLED: 'false', VITE_ENCODER_GATEWAY_URL: '',
    VITE_ENCODER_GATEWAY_MEDIA_BASE_URL: '', VITE_SOLAPATH_INVITE_BASE_URL: 'https://links.invalid',
  };
  return {
    mode: 'staging-recovery', envDir: false, envPrefix: 'SOLAPATH_UNUSED_', build: {outDir, sourcemap: false},
    define: Object.fromEntries(Object.entries(settings).map(([k, v]) => ['import.meta.env.' + k, JSON.stringify(v)])),
    plugins: [{
      name: 'isolated-staging-ios',
      enforce: 'pre',
      resolveId(id) {
        if ([lock, '@capacitor/push-notifications', '@capacitor/browser'].includes(id)) return '\0' + id;
      },
      load(id) {
        if (id === '\0' + lock && customerDevice) return [
          'globalThis.fetch=(' + customerFixtureFetch.toString() + ')(' +
            JSON.stringify(origin) + ',' + JSON.stringify(key) + ',globalThis.fetch.bind(globalThis),' +
            JSON.stringify(personalExportOwners) + ',' + JSON.stringify(personalExportColumns) + ');',
          // Lock the other ordinary browser network paths in the owner fixture bundle.
          'if(globalThis.XMLHttpRequest){const p=globalThis.XMLHttpRequest.prototype;Object.defineProperty(p,"open",{value(){throw Error("customer_fixture_xhr_denied")},configurable:false,writable:false});}',
          'for(const name of ["WebSocket","EventSource"]){const C=globalThis[name];if(C)Object.defineProperty(globalThis,name,{value:class extends C{constructor(){throw Error("customer_fixture_stream_denied")}},writable:false,configurable:false});}',
          'if(globalThis.navigator?.sendBeacon)Object.defineProperty(globalThis.navigator,"sendBeacon",{value:()=>false,writable:false,configurable:false});',
          'if(globalThis.open)Object.defineProperty(globalThis,"open",{value:()=>null,writable:false,configurable:false});',
        ].join('\n');
        if (id === '\0' + lock) return 'globalThis.fetch = (' + restrictedFetch.toString() +
          ')(' + JSON.stringify(origin) + ', globalThis.fetch.bind(globalThis), ' +
          JSON.stringify(signIn ? SIGN_IN_FIXTURES : null) + ');';
        if (id === '\0@capacitor/browser') return 'export const Browser={open:async()=>{throw Error("staging_browser_disabled")}}';
        if (id === '\0@capacitor/push-notifications') return [
          'const denied=async()=>({receive:"denied"});',
          'export const PushNotifications={checkPermissions:denied, requestPermissions:denied,',
          'register:async()=>{throw Error("staging_push_disabled")},unregister:async()=>{},',
          'addListener:async()=>({remove:async()=>{}})};'
        ].join('');
      },
      transform(code, id) {
        if (!id.startsWith(resolve('src') + '/')) return;
        // Remove embedded film, encoder and other service origins before
        // Vite substitutes the single allowed backend and hashes the assets.
        let next = code.replace(/\b(https?|wss?|rtmps?):\/\/[a-z0-9][\w.-]*(?::\d+)?/gi, '$1://service.invalid');
        if (id === resolve('src/main.tsx')) next = "import '" + lock + "';\n" + next;
        if (id === resolve('src/lib/secureStorage.ts')) next = next.replace('solapath_auth_', authPrefix(signIn, customerDevice));
        return next;
      },
      transformIndexHtml: {order: 'pre', handler(html) {
        return html.replace(/<(?:link|meta)\b[^>]*https?:\/\/[^>]*>/gi, '')
          .replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="' + policy + '">');
      }},
    }],
  };
}

export async function buildWeb(key, outDir = 'dist', options = {}) {
  const {build} = await import('vite');
  await build(stagingWebOptions(key, outDir, options));
}

function files(root, path = '') {
  return readdirSync(join(root, path), {withFileTypes:true}).flatMap(entry => {
    const name = path + entry.name;
    if (entry.isDirectory()) return files(root, name + '/');
    requireSafe(entry.isFile(), 'Unexpected link in app');
    return [name];
  }).sort();
}

export function checkBytes(bytes, key) {
  const text = bytes.toString('latin1').replaceAll('\0', '');
  for (const match of text.matchAll(/[\w.*-]{1,80}\.supabase\.(?:co|in|net)\b[\w.-]*/gi)) {
    requireSafe(match[0] === STAGING_REF + '.supabase.co', 'Foreign Supabase host');
  }
  for (const match of text.matchAll(/sb_publishable_[\w-]{12,}/g)) {
    requireSafe(match[0] === key, 'Foreign client key');
  }
  requireSafe(!/\.railway\.app|\.vercel\.app|\.solapath\.app|solapath_auth_|sb_secret_[\w-]{12,}|eyJ[\w-]{12,}\.[\w-]+\.[\w-]+/i.test(text),
    'Disallowed service, storage prefix or credential');
}

export function inspectWeb(root, key, {signIn = false, customerDevice = false} = {}) {
  requireSafe(!(signIn && customerDevice), 'Wrong staging identity');
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  requireSafe(html.includes('http-equiv="Content-Security-Policy" content="' + policy + '"') &&
    !/https?:\/\//.test(html.replace(policy, '')), 'Unexpected staging policy');
  const entry = html.match(/<script\b[^>]*\bsrc="\.\/(assets\/[\w.-]+\.js)"/)?.[1];
  requireSafe(entry, 'Missing local app entry');
  const script = readFileSync(join(root, entry), 'utf8');
  for (const mark of [origin, key, authPrefix(signIn, customerDevice),
    ...(customerDevice ? ['customer_fixture_request_denied','customer-device-qualification-v1','customer_fixture_xhr_denied','customer_fixture_stream_denied','export_my_communication_email_history_v1','start_ask_chat_v1'] :
      ['staging_ios_request_denied','staging_ios_fixture_required']),
    'staging_push_disabled', 'staging_browser_disabled', ...(signIn ? [...Object.values(SIGN_IN_FIXTURES),
      'staging_today_smoke_unavailable', 'Scripture is unavailable right now.', 'La Escritura no está disponible en este momento.'] :
      [...(customerDevice ? [] : ['deletion-v1']), 'Account options', 'Opciones de cuenta', 'Your profile was removed.', 'Se eliminó tu perfil.', 'Type DELETE', 'Escribe ELIMINAR'])]) {
    requireSafe(script.includes(mark), 'Incomplete staging client: required marker index ' + [origin, key, authPrefix(signIn, customerDevice)].indexOf(mark) + (mark === key ? '' : ' (' + mark + ')'));
  }
  const hash = createHash('sha256');
  const names = files(root);
  requireSafe(names.filter(name => /^assets\/index-[\w-]+\.js$/.test(name)).length === 1,
    'Unexpected stale web entry');
  for (const name of names) {
    const bytes = readFileSync(join(root, name));
    checkBytes(bytes, key);
    if (/^cordova(?:_plugins)?\.js$/.test(name) && bytes.length === 0) continue;
    hash.update(name).update('\0').update(createHash('sha256').update(bytes).digest());
  }
  return hash.digest('hex');
}

export function inspectApp(app, key, options) {
  requireSafe(app?.endsWith('.app'), 'Expected extracted staging app');
  const config = JSON.parse(readFileSync(join(app, 'capacitor.config.json'), 'utf8'));
  requireSafe(config.appId === 'com.rfgforge.solapath.staging' && config.appName === 'SOLAPATH Staging' &&
    !config.server?.url && !config.server?.allowNavigation && !config.plugins?.CapacitorHttp?.enabled,
  'Unsafe native configuration');
  for (const path of files(app)) {
    if (!path.startsWith('public/')) checkBytes(readFileSync(join(app, path)), key);
  }
  const digest = inspectWeb('dist', key, options);
  for (const root of ['ios/App/App/public', join(app, 'public')]) {
    requireSafe(inspectWeb(root, key, options) === digest, 'Staging assets changed during packaging');
  }
  return digest;
}

async function main() {
  const args = process.argv.slice(2);
  const options = {signIn: args[0] === '--sign-in-only', customerDevice: args[0] === '--customer-device'};
  if (options.signIn || options.customerDevice) args.shift();
  const key = configuration(process.env, options);
  const [mode, app] = args;
  if (mode === '--build') {
    await checkKey(key, fetch);
    await buildWeb(key, 'dist', options);
  } else {
    requireSafe(mode === '--verify', 'Unknown staging command');
    inspectApp(app, key, options);
  }
  console.log('Staging client web SHA-256', inspectWeb('dist', key, options));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const safeErrors = new Set([
    'Wrong staging identity', 'Rejecting shared client or server settings', 'Expected a staging publishable key',
    'Staging Auth must reject the invalid-key control', 'Staging Auth rejected client configuration',
    'Unexpected staging policy', 'Missing local app entry', 'Incomplete staging client',
    'Foreign Supabase host', 'Foreign client key', 'Disallowed service, storage prefix or credential',
    'Unsafe native configuration', 'Staging assets changed during packaging',
  ]);
  main().catch(error => {
    console.error(safeErrors.has(error?.message) ? error.message : 'Staging client verification failed.');
    process.exitCode = 1;
  });
}

