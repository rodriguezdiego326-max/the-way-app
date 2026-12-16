import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);
const dom = new JSDOM('<div id="root"></div>', { url: 'https://offline.invalid' });
for (const name of ['window', 'document', 'HTMLElement', 'Node']) {
  Object.defineProperty(globalThis, name, {value: dom.window[name], configurable: true});
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');

const paths = ['/bible/web/john.json', '/bible/rv1909/jhn.json'];
const calls = [];
let failSpanish = true;
const originalFetch = globalThis.fetch;
globalThis.fetch = async path => {
  calls.push(path);
  assert.ok(paths.includes(path), 'Only the bundled verse may be requested');
  if (path === paths[1] && failSpanish) return new Response(null, {status: 404});
  return new Response(readFileSync('src/data' + path));
};

const result = await build({
  entryPoints: ['tests/staging-signin-today/Today.tsx'],
  define: { 'import.meta.env.BASE_URL': '"/"' },
  tsconfig: 'tsconfig.app.json',
  format: 'esm', platform: 'node', write: false, bundle: true, jsx: 'automatic',
  plugins: [{
    name: 'isolated-today',
    setup(plugin) {
      plugin.onResolve({ filter: /^react(?:\/|$)/ }, args => ({
        path: pathToFileURL(require.resolve(args.path)).href, external: true,
      }));
      plugin.onResolve({ filter: /^@\/lib\/i18n$/ }, () => ({ path: 'language', namespace: 'offline' }));
      plugin.onLoad({ filter: /.*/, namespace: 'offline' }, () => ({
        contents: 'export const useLanguage = () => ({language: globalThis.__todayFixtureLanguage});',
      }));
    },
  }],
});

const { default: Today } = await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));
const host = document.getElementById('root');
let openedProfile = 0;
const root = createRoot(host);

async function show(language) {
  globalThis.__todayFixtureLanguage = language;
  await act(async () => root.render(createElement(Today, {
    profile: { display_name: 'Fixture' },
    onOpenProfile: () => { openedProfile++; },
  })));
}

after(async () => {
  await act(async () => root.unmount());
  dom.window.close();
  globalThis.fetch = originalFetch;
  delete globalThis.__todayFixtureLanguage;
});

test('English Today renders the actual bundled WEB verse and preserves the profile path', async () => {
  await show('en');
  assert.match(host.textContent, /Offline Scripture reading.*John 1:5.*The light shines/s);
  assert.match(host.textContent, /personalized daily walk is unavailable/);
  assert.equal(host.querySelector('[role=status]'), null);
  await act(async () => host.querySelector('[aria-label="Open profile"]').click());
  assert.equal(openedProfile, 1);
  assert.deepEqual(calls, [paths[0]]);
});

test('Spanish Today offers retry for an asset failure, then renders the actual bundled RV1909 verse', async () => {
  await show('es');
  assert.match(host.querySelector('[role=alert]').textContent, /No se pudo cargar la lectura local/);
  assert.equal(host.querySelector('[role=status]'), null);
  assert.doesNotMatch(host.textContent, /The light shines/);
  failSpanish = false;
  const retry = Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Intentar de nuevo');
  await act(async () => retry.click());
  assert.match(host.textContent, /Lectura bíblica sin conexión.*Juan 1:5.*tinieblas/s);
  assert.equal(host.querySelector('[role=alert]'), null);
  assert.deepEqual(calls, [paths[0], paths[1], paths[1]]);
});
