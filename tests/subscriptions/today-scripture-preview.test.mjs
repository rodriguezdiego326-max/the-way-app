import assert from 'node:assert/strict';
import { rm, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';

test('Today settles Scripture errors and renders the selected translation after a walk retry', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'solapath-today-test-'));
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://solapath.invalid' });
  const globals = {
    window: dom.window,
    document: dom.window.document,
    localStorage: dom.window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
    MessageChannel: class {
      port1 = { onmessage: null };
      port2 = { postMessage: () => setImmediate(() => this.port1.onmessage?.()) };
    },
  };
  const previous = Object.fromEntries(Object.keys(globals).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }

  let language = 'en';
  let walkRequest = Promise.resolve({ error: { code: 'unavailable' } });
  let scripture;
  const requests = [];
  const profile = { id: 'fixture-owner', display_name: 'Fixture', available_time_minutes: 7 };
  const now = new Date();
  const walkDate = [now.getFullYear(), String(now.getMonth()+1).padStart(2,'0'), String(now.getDate()).padStart(2,'0')].join('-');
  const session = { user: { id: profile.id }, access_token: 'synthetic-render-fixture' };
  globalThis.__todayFixture = {
    session,
    language: () => language,
    walk: () => walkRequest,
    verses: (...args) => {
      requests.push(args);
      return scripture();
    },
  };
  const fixtures = {
    '@/lib/supabase': `export const supabase = {
      auth: {
        getSession: async () => ({data:{session:globalThis.__todayFixture.session},error:null}),
        onAuthStateChange: () => ({data:{subscription:{unsubscribe(){}}}}),
      },
      from(table) {
        if (table !== 'walks') throw new Error('Unexpected table');
        return {select() {return this}, eq() {return this}, abortSignal() {return this}, maybeSingle() {return globalThis.__todayFixture.walk()}};
      }
    };`,
    '@/lib/i18n': `export const useLanguage = () => ({language: globalThis.__todayFixture.language(), t: text => text});`,
    '@/lib/bibleEngine': `export const fetchVerses = (...args) => globalThis.__todayFixture.verses(...args);
      export const fetchChapter = (...args) => globalThis.__todayFixture.verses(...args);`,
    '@/lib/reflectionEngine': `export const isSubstantiveReflection = () => false;
      export const loadWalkReflection = async () => null;
      export const reflectionContainsQuestion = () => false;
      export const generateReflectionResponse = () => {};
      export const saveReflectionAndResponse = () => {};
      export const saveUserReflection = () => {};
      export const updateUserReflectionById = () => {};
      export const isWalkPassageLocked = () => false;`,
    '@/lib/intelligenceService': `export const isMemoryEnabled = async () => false;`,
    '@/hooks/useAiConsentGate': `export const useAiConsentGate = () => ({ensureAiConsent: () => false, consentDialog: null});`,
  };
  try {
    const result = await build({
      stdin: {
        contents: `export { default as Today } from './src/screens/TodayScreen.tsx';
          export { act, createElement } from 'react';
          export { createRoot } from 'react-dom/client';`,
        resolveDir: process.cwd(),
      },
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'node',
      tsconfig: 'tsconfig.app.json',
      define: { 'process.env.NODE_ENV': '"development"' },
      plugins: [{
        name: 'today-test-boundaries',
        setup(builder) {
          builder.onResolve({ filter: /^@\// }, ({ path }) => Object.hasOwn(fixtures, path)
            ? { path, namespace: 'today-fixture' } : undefined);
          builder.onResolve({ filter: /^\.\/supabase$/ }, () => ({path:'@/lib/supabase',namespace:'today-fixture'}));
          builder.onLoad({ filter: /.*/, namespace: 'today-fixture' }, ({ path }) => ({ contents: fixtures[path] }));
        },
      }],
    });
    const bundle = join(folder, 'today.mjs');
    await writeFile(bundle, result.outputFiles[0].text);
    const { Today, act, createElement, createRoot } = await import(pathToFileURL(bundle).href);
    const container = dom.window.document.getElementById('root');
    const root = createRoot(container);
    const show = () => root.render(createElement(Today, { profile }));
    try {
      await act(async () => { show(); });
      assert.match(container.textContent, /Scripture is unavailable right now/);
      assert.doesNotMatch(container.textContent, /Loading Scripture/);
      assert.equal(requests.length, 0);

      walkRequest = Promise.resolve({ data: { id: 'fixture-walk', user_id:profile.id, walk_date:walkDate, status:'pending', passage_reference: 'John 1:5–7', estimated_minutes: 5 } });
      let finishEnglish;
      const englishRequest = new Promise(resolve => { finishEnglish = resolve; });
      scripture = () => englishRequest;
      const retry = [...container.querySelectorAll('button')].find(button => button.textContent.trim() === 'Try Again');
      assert.ok(retry);
      await act(async () => { retry.click(); });
      assert.match(container.textContent, /Loading Scripture/);
      assert.deepEqual(requests, [['John', 1, 5, 7, 'WEB']]);

      language = 'es';
      dom.window.localStorage.setItem('solapath_translation', 'RV1909');
      scripture = () => Promise.reject(new Error('Scripture fixture unavailable'));
      await act(async () => { show(); });
      assert.match(container.textContent, /La Escritura no está disponible en este momento/);
      assert.doesNotMatch(container.textContent, /Cargando la Escritura/);
      assert.deepEqual(requests, [['John', 1, 5, 7, 'WEB'], ['John', 1, 5, 7, 'RV1909']]);

      await act(async () => { finishEnglish({ verses: [{ text: 'The light shines in the darkness.' }] }); });
      assert.doesNotMatch(container.textContent, /The light shines/);
      assert.match(container.textContent, /La Escritura no está disponible en este momento/);

      dom.window.localStorage.setItem('solapath_translation', 'WEB');
      scripture = async () => ({ verses: [
        { text: 'The light shines in the darkness.' },
        { text: 'A man came, sent from God.' },
        { text: 'He came as a witness.' },
      ] });
      await act(async () => { show(); });
      assert.match(container.querySelector('blockquote').textContent, /The light shines/);
      assert.doesNotMatch(container.querySelector('blockquote').textContent, /He came as a witness/);
      assert.match(container.textContent, /He came as a witness/);
      assert.doesNotMatch(container.textContent, /La Escritura no está disponible|Cargando la Escritura/);
    } finally {
      await act(() => root.unmount());
    }
  } finally {
    dom.window.close();
    delete globalThis.__todayFixture;
    for (const [name, descriptor] of Object.entries(previous)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
    await rm(folder, { recursive: true, force: true });
  }
});
