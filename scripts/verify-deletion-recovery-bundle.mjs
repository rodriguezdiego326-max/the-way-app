// The simulator gets an isolated Vite build. Never use this bundle for distribution.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';

const backend = 'https://recovery.invalid';
const key = 'offline-only-invalid-anon-key';
const policy = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; media-src 'self'; object-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";
const copy = [
  'Account options', 'Opciones de cuenta', 'Delete My Account', 'Eliminar mi cuenta',
  'Type DELETE', 'Escribe ELIMINAR',
  'Your profile was removed. Confirm again to finish deleting your sign-in.',
  'Se eliminó tu perfil. Vuelve a confirmar para terminar de eliminar tu acceso.',
];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

async function buildOffline(outDir) {
  // Exclude .env files and ambient client settings, including during config loading.
  for (const name of Object.keys(process.env)) {
    if (name.startsWith('VITE_')) delete process.env[name];
  }
  Object.assign(process.env, {
    VITE_SUPABASE_URL: backend,
    VITE_SUPABASE_ANON_KEY: key,
    VITE_ENCODER_GATEWAY_ENABLED: 'false',
    VITE_SOLAPATH_INVITE_BASE_URL: 'https://links.invalid',
  });
  const {build} = await import('vite');
  await build({
    envDir: false,
    build: {outDir},
    plugins: [{
      name: 'offline-recovery-simulator',
      enforce: 'pre',
      // The purpose films and several service links are literals, independent of Auth.
      // Substitute before hashing chunks. Leave repository sources untouched.
      transform(code, id) {
        if (!id.startsWith(resolve('src') + '/')) return;
        return code.replace(/\b(https?|wss?|rtmps?):\/\/[a-z0-9][\w.-]*(?::\d+)?/gi, '$1://service.invalid');
      },
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          return html
            .replace(/<(?:link|meta)\b[^>]*https?:\/\/[^>]*>/gi, '')
            .replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="${policy}">`);
        },
      },
    }],
  });
}

function files(root, prefix = '') {
  return readdirSync(join(root, prefix), {withFileTypes: true}).flatMap(entry => {
    const path = prefix + entry.name;
    if (entry.isDirectory()) return files(root, path + '/');
    assert.ok(entry.isFile(), 'Unexpected link or special file in the web bundle');
    return [path];
  }).sort();
}

function checkOffline(bytes) {
  // Avoid logging a matched value on failure. Include UTF-16 native string literals.
  const text = bytes.toString('latin1').replaceAll('\0', '');
  assert.ok(!/\.supabase\.(?:co|in|net)\b|\b(?:sb_(?:publishable|secret)_[\w-]{12,}|eyJ[\w-]{12,}\.[\w-]+\.[\w-]+)/i.test(text),
    'Hosted backend reference or credential in the simulator bundle');
}

function inspect(root) {
  const hash = createHash('sha256');
  const app = dirname(root);
  if (app.endsWith('.app')) {
    const config = JSON.parse(readFileSync(join(app, 'capacitor.config.json'), 'utf8'));
    assert.ok(config.appId === 'invalid.solapath.recovery' && !config.server?.url, 'Unexpected Capacitor target');
    for (const name of files(app)) {
      if (!name.startsWith('public/')) checkOffline(readFileSync(join(app, name)));
    }
  }
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  assert.ok(html.includes(`http-equiv="Content-Security-Policy" content="${policy}"`), 'Missing local-only CSP');
  assert.ok(!/https?:\/\//i.test(html), 'Unexpected external link in HTML');
  const entry = html.match(/<script\b[^>]*\bsrc="\.\/(assets\/[\w.-]+\.js)"/)?.[1];
  assert.ok(entry, 'Missing relative application entry');
  for (const name of files(root)) {
    const bytes = readFileSync(join(root, name));
    checkOffline(bytes);
    // Capacitor can add empty Cordova compatibility shims during sync.
    if (['cordova.js', 'cordova_plugins.js'].includes(name) && bytes.length === 0) continue;
    hash.update(name).update('\0').update(sha(bytes));
  }
  const entryScript = readFileSync(join(root, entry), 'utf8');
  assert.ok(entryScript.includes(backend) && entryScript.includes(key), 'Missing synthetic Auth configuration');
  for (const phrase of copy) assert.ok(entryScript.includes(phrase), `Missing recovery copy — ${phrase}`);
  return hash.digest('hex');
}

const [command, ...paths] = process.argv.slice(2);
if (command === '--build') {
  assert.ok(paths.length <= 1);
  const outDir = paths[0] ?? 'dist';
  await buildOffline(outDir);
  console.log('Offline English and Spanish recovery web bundle SHA-256', inspect(outDir));
} else {
  assert.ok(command === '--verify' && paths.length > 0, 'Use --build [output] or --verify <web root> [copies...]');
  const [reference, ...copies] = paths.map(inspect);
  for (const digest of copies) assert.equal(digest, reference, 'Web bundle changed during packaging');
  console.log(`Verified ${paths.length} offline web bundle(s) with English and Spanish recovery copy. SHA-256 ${reference}`);
}
