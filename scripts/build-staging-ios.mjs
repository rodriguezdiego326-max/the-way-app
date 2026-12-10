// For the manually selected, separate iOS staging target only. Do not import this
// module into the ordinary app. No project key, token or settings are logged.
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {STAGING_REF} from './verify-subscription-staging-anonymous.mjs';

export const origin = 'https://' + STAGING_REF + '.supabase.co';
const prefix = 'solapath_staging_recovery_auth_';
const policy = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' " + origin + "; media-src 'self'; form-action 'none'; base-uri 'none'";
function requireSafe(condition, message) {
  if (!condition) throw new Error(message);
}

export function configuration(env) {
  requireSafe(env.CM_BRANCH === 'codex/ios-subscription-release-integration' &&
    env.BUNDLE_ID === 'com.rfgforge.solapath.staging' &&
    env.SOLAPATH_STAGING_PROJECT === STAGING_REF &&
    STAGING_REF === 'ovtkhdsvbkvqjbkujrqw', 'Wrong staging identity');
  requireSafe(!Object.keys(env).some(name => /^(VITE_|SUPABASE_)/.test(name)),
    'Rejecting shared client or server settings');
  const key = env.SOLAPATH_STAGING_PUBLISHABLE_KEY;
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
export function restrictedFetch(target, send) {
  return async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const get = req.method === 'GET';
    if (url.protocol === 'capacitor:' && url.host === 'localhost' && get) return send(req);
    let allow = false;
    const synthetic = /^[a-z0-9._+-]+@example\.invalid$/i;
    if (url.origin === target && !url.username && !url.password) {
      if (get) {
        allow = ['/auth/v1/user', '/rest/v1/profiles', '/rest/v1/activity_notifications',
          '/rest/v1/walks'].includes(url.pathname);
      } else if (req.method === 'POST') {
        allow = ['/auth/v1/logout', '/functions/v1/delete-account'].includes(url.pathname);
        if (url.pathname === '/auth/v1/token') {
          const body = await req.clone().json();
          allow = !('phone' in body) && ((url.search === '?grant_type=refresh_token' &&
            typeof body.refresh_token === 'string') || (url.search === '?grant_type=password' &&
            synthetic.test(body.email) && typeof body.password === 'string'));
        }
      }
    }
    if (!allow) throw new Error('staging_ios_request_denied');
    const response = await send(new Request(req, {redirect: 'error', credentials: 'omit'}));
    if (response.ok && ['/auth/v1/token', '/auth/v1/user'].includes(url.pathname)) {
      const body = await response.clone().json();
      const user = url.pathname === '/auth/v1/token' ? body.user : body;
      if (!synthetic.test(user?.email) || user?.app_metadata?.solapath_fixture !== 'deletion-v1') {
        throw new Error('staging_ios_fixture_required');
      }
    }
    return response;
  };
}

export async function buildWeb(key, outDir = 'dist') {
  const {build} = await import('vite');
  const lock = 'virtual:staging-ios-lock';
  const settings = {
    VITE_SUPABASE_URL: origin, VITE_SUPABASE_ANON_KEY: key,
    VITE_ENCODER_GATEWAY_ENABLED: 'false', VITE_ENCODER_GATEWAY_URL: '',
    VITE_ENCODER_GATEWAY_MEDIA_BASE_URL: '', VITE_SOLAPATH_INVITE_BASE_URL: 'https://links.invalid',
  };
  await build({
    envDir: false, envPrefix: 'SOLAPATH_UNUSED_', build: {outDir, sourcemap: false},
    define: Object.fromEntries(Object.entries(settings).map(([k, v]) => ['import.meta.env.' + k, JSON.stringify(v)])),
    plugins: [{
      name: 'isolated-staging-ios',
      enforce: 'pre',
      resolveId(id) {
        if ([lock, '@capacitor/push-notifications', '@capacitor/browser'].includes(id)) return '\0' + id;
      },
      load(id) {
        if (id === '\0' + lock) return 'globalThis.fetch = (' + restrictedFetch.toString() +
          ')(' + JSON.stringify(origin) + ', globalThis.fetch.bind(globalThis));';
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
        if (id === resolve('src/lib/secureStorage.ts')) next = next.replace('solapath_auth_', prefix);
        return next;
      },
      transformIndexHtml: {order: 'pre', handler(html) {
        return html.replace(/<(?:link|meta)\b[^>]*https?:\/\/[^>]*>/gi, '')
          .replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="' + policy + '">');
      }},
    }],
  });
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

export function inspectWeb(root, key) {
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  requireSafe(html.includes('http-equiv="Content-Security-Policy" content="' + policy + '"') &&
    !/https?:\/\//.test(html.replace(policy, '')), 'Unexpected staging policy');
  const entry = html.match(/<script\b[^>]*\bsrc="\.\/(assets\/[\w.-]+\.js)"/)?.[1];
  requireSafe(entry, 'Missing local app entry');
  const script = readFileSync(join(root, entry), 'utf8');
  for (const mark of [origin, key, prefix, 'staging_ios_request_denied', 'staging_ios_fixture_required',
    'staging_push_disabled', 'staging_browser_disabled', 'deletion-v1', 'Account options', 'Opciones de cuenta',
    'Your profile was removed.', 'Se eliminó tu perfil.', 'Type DELETE', 'Escribe ELIMINAR']) {
    requireSafe(script.includes(mark), 'Incomplete staging client');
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

export function inspectApp(app, key) {
  requireSafe(app?.endsWith('.app'), 'Expected extracted staging app');
  const config = JSON.parse(readFileSync(join(app, 'capacitor.config.json'), 'utf8'));
  requireSafe(config.appId === 'com.rfgforge.solapath.staging' && config.appName === 'SOLAPATH Staging' &&
    !config.server?.url && !config.server?.allowNavigation && !config.plugins?.CapacitorHttp?.enabled,
  'Unsafe native configuration');
  for (const path of files(app)) {
    if (!path.startsWith('public/')) checkBytes(readFileSync(join(app, path)), key);
  }
  const digest = inspectWeb('dist', key);
  for (const root of ['ios/App/App/public', join(app, 'public')]) {
    requireSafe(inspectWeb(root, key) === digest, 'Staging assets changed during packaging');
  }
  return digest;
}

async function main() {
  const key = configuration(process.env);
  const [mode, app] = process.argv.slice(2);
  if (mode === '--build') {
    await checkKey(key, fetch);
    await buildWeb(key);
  } else {
    requireSafe(mode === '--verify', 'Unknown staging command');
    inspectApp(app, key);
  }
  console.log('Staging client web SHA-256', inspectWeb('dist', key));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => { console.error('Staging client verification failed. No upload permitted.'); process.exitCode = 1; });
}
