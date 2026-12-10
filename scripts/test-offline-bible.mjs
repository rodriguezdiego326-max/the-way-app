import assert from 'node:assert/strict';
import test, { after, afterEach } from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';

// Exercise the real boundary, reader, local providers, and language context.
// Only the authenticated application and the packaged-asset transport are fixtures.
const dom = new JSDOM('<!doctype html><body><div id="root"></div></body>', {
  url: 'https://solapath.example', pretendToBeVisual: true,
});
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLSelectElement', 'Node', 'NodeFilter', 'MutationObserver', 'localStorage']) {
  Object.defineProperty(globalThis, key, { value: key === 'window' ? dom.window : dom.window[key], configurable: true });
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.requestAnimationFrame = callback => window.requestAnimationFrame(callback);
globalThis.cancelAnimationFrame = handle => window.cancelAnimationFrame(handle);
const { createElement, useEffect, act } = await import('react');
const { createRoot } = await import('react-dom/client');
const require = createRequire(import.meta.url);
const cwd = process.cwd();
const bundled = await build({
  stdin: {
    contents: `export { default as Boundary } from './src/components/OfflineReadingBoundary';
      export { default as Reader } from './src/screens/OfflineBibleScreen';
      export { LanguageProvider } from './src/lib/i18n';`,
    resolveDir: cwd, loader: 'tsx',
  },
  bundle: true, write: false, metafile: true, format: 'esm', platform: 'node', tsconfig: 'tsconfig.app.json',
  mainFields: ['module', 'main'], jsx: 'automatic',
  define: { 'import.meta.env.BASE_URL': JSON.stringify('./') },
  plugins: [{ name: 'shared-react', setup(b) {
    b.onResolve({ filter: /^react(?:\/|$)/ }, args => ({ path: pathToFileURL(require.resolve(args.path)).href, external: true }));
  } }],
});
const directory = mkdtempSync(join(tmpdir(), 'solapath-offline-ui-'));
const modulePath = join(directory, 'reader.mjs');
writeFileSync(modulePath, bundled.outputFiles[0].text);
const originalFetch = globalThis.fetch;
const preferenceKey = 'solapath_offline_bible_v1';
const host = document.getElementById('root');
let generation = 0;
let root;
let fixture;

function online(value) {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value });
}
function asset(path) {
  return JSON.parse(readFileSync(resolve(cwd, 'src/data', path), 'utf8'));
}
function response(path) {
  return { ok: true, status: 200, json: async () => asset(path) };
}
function setup({ language = 'en', connected = false, preferences } = {}) {
  localStorage.clear();
  localStorage.setItem('solapath_ui_language', language);
  if (preferences !== undefined) localStorage.setItem(preferenceKey, typeof preferences === 'string' ? preferences : JSON.stringify(preferences));
  online(connected);
  fixture = { requests: [], external: [], overrides: new Map() };
  globalThis.fetch = async input => {
    const raw = typeof input === 'string' ? input : input.url;
    const url = new URL(raw, window.location.href);
    if (url.origin !== window.location.origin || !/^\/bible\/(web|rv1909)\/[a-z0-9]+\.json$/.test(url.pathname)) {
      fixture.external.push(raw);
      throw new Error(`Unexpected non-bundled request: ${raw}`);
    }
    const path = url.pathname.slice(1);
    fixture.requests.push(path);
    return fixture.overrides.has(path) ? fixture.overrides.get(path)() : response(path);
  };
  return fixture;
}
async function components() {
  // A fresh module gives each test the same empty provider cache as a cold start.
  return import(`${pathToFileURL(modulePath).href}?test=${++generation}`);
}
async function mount(element) {
  root = createRoot(host);
  await act(async () => root.render(element));
}
async function unmount() {
  if (root) { await act(async () => root.unmount()); root = null; }
}
const button = label => [...host.querySelectorAll('button')].find(item => (item.getAttribute('aria-label') ?? item.textContent.trim()) === label);
async function click(label) {
  const target = button(label);
  assert.ok(target, `Missing button: ${label}`);
  await act(async () => target.click());
}
function select(label) {
  const target = host.querySelector(`select[aria-label="${label}"]`);
  assert.ok(target, `Missing select: ${label}`);
  return target;
}
async function choose(label, value) {
  const target = select(label);
  assert.ok([...target.options].some(option => option.value === String(value)), `Missing ${label} option: ${value}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(target, String(value));
    target.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
}
function prefs(values = {}) {
  return { version: 1, translation: 'WEB', book: 'John', chapter: 1, textScale: 'default', scrollTop: 0, ...values };
}
function chapter(path, number) {
  return asset(path).chapters.find(item => item.chapter === number);
}
function assertChapter(path, number) {
  const article = host.querySelector('article');
  assert.ok(article, 'Loaded Scripture has its own article');
  assert.equal(article.getAttribute('translate'), 'no');
  for (const verse of chapter(path, number).verses) assert.ok(article.textContent.includes(verse.text), `Missing source text for ${path} ${number}:${verse.verse}`);
  return article;
}
afterEach(async () => {
  await unmount();
  if (fixture) assert.deepEqual(fixture.external, [], 'Reader must not contact a server');
  globalThis.fetch = originalFetch;
});
after(() => { dom.window.close(); rmSync(directory, { recursive: true, force: true }); });

test('offline boundary and reader do not import account engines or Supabase', () => {
  const accountInputs = Object.keys(bundled.metafile.inputs).filter(path => /(?:supabase|bibleEngine|pushNotifications|onboardingReminders|useActivityUnread|appleSubscriptions)/i.test(path));
  assert.deepEqual(accountInputs, []);
});

for (const [name, session] of [
  ['cached session', { user: { id: 'cached-account' }, expires_at: 4102444800 }],
  ['expired session', { user: { id: 'cached-account' }, expires_at: 1 }],
  ['no session', null],
]) {
  test(`offline cold start opens bundled Scripture without mounting the account app: ${name}`, async () => {
    setup();
    const sessionSnapshot = JSON.stringify(session);
    localStorage.setItem('sb-fixture-auth-token', sessionSnapshot);
    const { Boundary, LanguageProvider } = await components();
    let appRenders = 0;
    await mount(createElement(LanguageProvider, null, createElement(Boundary, {
      renderApp: () => { appRenders++; throw new Error('Account app must not initialize on an offline cold start'); },
    })));
    assert.equal(appRenders, 0);
    assert.match(host.textContent, /Offline Bible/);
    assertChapter('bible/web/john.json', 1);
    assert.equal(localStorage.getItem('sb-fixture-auth-token'), sessionSnapshot);
    assert.ok(button('Return to SOLAPATH'));
  });
}

test('manual entry works with an inaccurate online hint; reconnection waits for explicit return and remounts the unchanged profile gate', async () => {
  setup({ connected: true });
  const { Boundary, LanguageProvider } = await components();
  const profile = Object.freeze({ id: 'account', onboarding_completed: false, app_language: 'en' });
  const profileSnapshot = JSON.stringify(profile);
  const calls = { mounts: 0, cleanups: 0, checks: 0 };
  function AccountGate({ onReadOfflineBible }) {
    useEffect(() => { calls.mounts++; calls.checks++; return () => { calls.cleanups++; }; }, []);
    return createElement('section', null,
      createElement('p', { role: 'alert' }, 'Profile status is unverified: row policy denied'),
      createElement('button', { onClick: onReadOfflineBible }, 'Read Bible offline'));
  }
  await mount(createElement(LanguageProvider, null, createElement(Boundary, {
    renderApp: onReadOfflineBible => createElement(AccountGate, { onReadOfflineBible }),
  })));
  assert.deepEqual(calls, { mounts: 1, cleanups: 0, checks: 1 });
  await click('Read Bible offline');
  assert.deepEqual(calls, { mounts: 1, cleanups: 1, checks: 1 });
  assert.equal(host.querySelector('[role="alert"]'), null);
  assertChapter('bible/web/john.json', 1);
  await act(async () => {
    online(false); window.dispatchEvent(new window.Event('offline'));
    online(true); window.dispatchEvent(new window.Event('online'));
  });
  assert.match(host.textContent, /Offline Bible/);
  assert.deepEqual(calls, { mounts: 1, cleanups: 1, checks: 1 });
  await click('Return to SOLAPATH');
  assert.deepEqual(calls, { mounts: 2, cleanups: 1, checks: 2 });
  assert.match(host.querySelector('[role="alert"]').textContent, /row policy denied/);
  assert.equal(host.querySelector('article'), null);
  assert.equal(JSON.stringify(profile), profileSnapshot);
});

test('WEB navigation preserves source headings and numbered text, and local font/chapter preferences survive remount', async () => {
  setup({ preferences: prefs({ book: 'Psalm', chapter: 3 }) });
  localStorage.setItem('solapath_translation', 'WEB');
  const { Reader, LanguageProvider } = await components();
  const element = createElement(LanguageProvider, null, createElement(Reader, { onReturnToApp() {} }));
  await mount(element);
  assert.equal(select('Book').options.length, 66);
  assert.equal(select('Chapter').options.length, 150);
  const article = assertChapter('bible/web/psalms.json', 3);
  for (const heading of chapter('bible/web/psalms.json', 3).headings) assert.ok(article.textContent.includes(heading.text));
  assert.match(article.textContent, /Selah\./);
  await click('Next chapter');
  assert.equal(select('Chapter').value, '4');
  assertChapter('bible/web/psalms.json', 4);
  await click('Previous chapter');
  await choose('Book', 'John');
  await choose('Chapter', 2);
  await choose('Text size', 'extra_large');
  assert.ok(assertChapter('bible/web/john.json', 2).querySelector('p').classList.contains('text-[22px]'));
  const reading = host.querySelector('main[aria-label="Bible reading"]');
  await act(async () => {
    reading.scrollTop = 246;
    reading.dispatchEvent(new window.Event('scroll', { bubbles: true }));
  });
  const saved = JSON.parse(localStorage.getItem(preferenceKey));
  assert.equal(saved.book, 'John');
  assert.equal(saved.chapter, 2);
  assert.equal(saved.textScale, 'extra_large');
  assert.equal(saved.scrollTop, 246);
  assert.equal(localStorage.getItem('solapath_translation'), 'WEB');
  await unmount();
  await mount(element);
  assert.equal(select('Book').value, 'John');
  assert.equal(select('Chapter').value, '2');
  assert.equal(select('Text size').value, 'extra_large');
  assertChapter('bible/web/john.json', 2);
  assert.equal(host.querySelector('main').scrollTop, 246);
  assert.equal(host.querySelector('nav'), null, 'No account navigation is rendered');
});

test('Spanish reader uses real RV1909 text; translation changes remain local and retain the Spanish interface', async () => {
  setup({ language: 'es' });
  localStorage.setItem('solapath_translation', 'RV1909');
  const { Reader, LanguageProvider } = await components();
  await mount(createElement(LanguageProvider, null, createElement(Reader, { onReturnToApp() {} })));
  assert.match(host.textContent, /Biblia sin conexión/);
  assert.equal(select('Traducción').value, 'RV1909');
  assert.equal(select('Libro').value, 'John');
  assert.equal(assertChapter('bible/rv1909/jhn.json', 1).getAttribute('lang'), 'es');
  await choose('Libro', 'Genesis');
  await choose('Capítulo', 2);
  assertChapter('bible/rv1909/gen.json', 2);
  await choose('Traducción', 'WEB');
  assert.equal(assertChapter('bible/web/genesis.json', 2).getAttribute('lang'), 'en');
  assert.ok(button('Volver a SOLAPATH'));
  assert.equal(localStorage.getItem('solapath_ui_language'), 'es');
  assert.equal(localStorage.getItem('solapath_translation'), 'RV1909');
  assert.equal(JSON.parse(localStorage.getItem(preferenceKey)).translation, 'WEB');
});

test('a missing bundled asset shows a recoverable error and retries the same chapter without fake verses', async () => {
  setup({ preferences: prefs({ book: 'Habakkuk', chapter: 3 }) });
  const path = 'bible/web/habakkuk.json';
  fixture.overrides.set(path, async () => ({ ok: false, status: 404 }));
  const { Reader, LanguageProvider } = await components();
  await mount(createElement(LanguageProvider, null, createElement(Reader, { onReturnToApp() {} })));
  assert.ok(button('Try Again'));
  assert.equal(host.querySelector('article'), null);
  assert.equal(select('Book').value, 'Habakkuk');
  assert.equal(select('Chapter').value, '3');
  fixture.overrides.delete(path);
  await click('Try Again');
  assertChapter(path, 3);
  assert.equal(button('Try Again'), undefined);
  assert.equal(fixture.requests.filter(request => request === path).length, 2);
});

test('a delayed WEB response cannot replace a newer RV1909 chapter after a translation change', async () => {
  setup();
  let finish;
  fixture.overrides.set('bible/web/john.json', () => new Promise(resolveResponse => { finish = () => resolveResponse(response('bible/web/john.json')); }));
  const { Reader, LanguageProvider } = await components();
  await mount(createElement(LanguageProvider, null, createElement(Reader, { onReturnToApp() {} })));
  assert.equal(typeof finish, 'function');
  await choose('Translation', 'RV1909');
  assertChapter('bible/rv1909/jhn.json', 1);
  await act(async () => finish());
  assert.equal(select('Translation').value, 'RV1909');
  assert.equal(assertChapter('bible/rv1909/jhn.json', 1).getAttribute('lang'), 'es');
  assert.equal(host.querySelector('article').textContent.includes(chapter('bible/web/john.json', 1).verses[0].text), false);
});

test('returning while a chapter is loading ignores the late response and preserves the account gate', async () => {
  setup();
  let finish;
  fixture.overrides.set('bible/web/john.json', () => new Promise(resolveResponse => { finish = () => resolveResponse(response('bible/web/john.json')); }));
  const { Boundary, LanguageProvider } = await components();
  let accountRenders = 0;
  await mount(createElement(LanguageProvider, null, createElement(Boundary, {
    renderApp: () => { accountRenders++; return createElement('p', { role: 'alert' }, 'Sign in required'); },
  })));
  await click('Return to SOLAPATH');
  assert.equal(accountRenders, 1);
  await act(async () => finish());
  assert.equal(accountRenders, 1);
  assert.equal(host.textContent, 'Sign in required');
  assert.equal(host.querySelector('article'), null);
});

test('corrupt local preferences cannot break the public reader or select an unsupported translation', async () => {
  setup({ preferences: '{invalid JSON' });
  localStorage.setItem('solapath_translation', 'UNLICENSED');
  const { Reader, LanguageProvider } = await components();
  await mount(createElement(LanguageProvider, null, createElement(Reader, { onReturnToApp() {} })));
  assert.equal(select('Translation').value, 'WEB');
  assert.equal(select('Book').value, 'John');
  assert.equal(select('Chapter').value, '1');
  assertChapter('bible/web/john.json', 1);
  assert.deepEqual([...select('Translation').options].map(option => option.value).sort(), ['RV1909', 'WEB']);
});
